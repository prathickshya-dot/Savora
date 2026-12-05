import { OnlineRecipe } from "@/lib/recipes/types";
import { RecipeProviderError } from "@/lib/recipes/providers/themealdb";

type SpoonacularIngredient = { name?: string; original?: string; amount?: number; unit?: string };
type SpoonacularStep = { step?: string };
type SpoonacularRecipe = {
  id?: number;
  title?: string;
  cuisines?: string[];
  dishTypes?: string[];
  extendedIngredients?: SpoonacularIngredient[];
  analyzedInstructions?: { steps?: SpoonacularStep[] }[];
  readyInMinutes?: number;
  servings?: number;
  sourceUrl?: string;
};
type SpoonacularResponse = { results?: SpoonacularRecipe[]; totalResults?: number };

const API_ROOT = "https://api.spoonacular.com/recipes/complexSearch";
const ATTRIBUTION_URL = "https://spoonacular.com/food-api";

function providerKey() {
  return process.env.SPOONACULAR_API_KEY?.trim() ?? "";
}

function validHttpsUrl(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

async function request(params: URLSearchParams) {
  const key = providerKey();
  if (!key) throw new RecipeProviderError("Spoonacular is not configured.", 503, "spoonacular_not_configured");
  params.set("apiKey", key);
  let response: Response;
  try {
    response = await fetch(`${API_ROOT}?${params}`, { signal: AbortSignal.timeout(8_000), next: { revalidate: 900 } });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new RecipeProviderError("Spoonacular took too long to respond.", 504, "spoonacular_timeout");
    }
    throw new RecipeProviderError("Spoonacular could not be reached.", 502, "spoonacular_unavailable");
  }
  if (response.status === 401 || response.status === 403) {
    throw new RecipeProviderError("Spoonacular rejected its API key. Check your server configuration and account status.", 502, "spoonacular_auth_error");
  }
  if (response.status === 402 || response.status === 429) {
    throw new RecipeProviderError("Spoonacular's daily API quota is unavailable. Try again later or check your plan.", 429, "spoonacular_quota");
  }
  if (!response.ok) throw new RecipeProviderError("Spoonacular returned an error.", 502, "spoonacular_error");
  try {
    return await response.json() as SpoonacularResponse;
  } catch {
    throw new RecipeProviderError("Spoonacular returned an unreadable response.", 502, "spoonacular_invalid_response");
  }
}

function normalizeRecipe(recipe: SpoonacularRecipe): OnlineRecipe | null {
  if (!Number.isSafeInteger(recipe.id) || !recipe.title?.trim()) return null;
  const instructions = (recipe.analyzedInstructions ?? [])
    .flatMap((section) => section.steps ?? [])
    .map((step) => step.step?.trim() ?? "")
    .filter(Boolean);
  return {
    id: String(recipe.id),
    provider: "spoonacular",
    name: recipe.title.trim(),
    cuisine: recipe.cuisines?.[0] ?? null,
    category: recipe.dishTypes?.[0] ?? null,
    ingredients: (recipe.extendedIngredients ?? []).flatMap((ingredient) => {
      const name = ingredient.name?.trim();
      if (!name) return [];
      const measure = ingredient.original?.trim() || (ingredient.amount !== undefined ? `${ingredient.amount} ${ingredient.unit ?? ""}`.trim() : null);
      return [{ name, measure }];
    }),
    instructions,
    cookingMinutes: typeof recipe.readyInMinutes === "number" ? recipe.readyInMinutes : null,
    servings: typeof recipe.servings === "number" ? recipe.servings : null,
    sourceUrl: validHttpsUrl(recipe.sourceUrl),
    attributionUrl: ATTRIBUTION_URL,
  };
}

export async function searchSpoonacular(options: {
  query: string;
  mode: "name" | "ingredient";
  cuisine: string;
  category: string;
  page: number;
}) {
  const params = new URLSearchParams({
    number: "12",
    offset: String(options.page * 12),
    addRecipeInformation: "true",
    fillIngredients: "true",
  });
  if (options.query && options.mode === "name") params.set("query", options.query);
  if (options.query && options.mode === "ingredient") params.set("includeIngredients", options.query);
  if (options.cuisine) params.set("cuisine", options.cuisine);
  if (options.category) {
    const categoryTypes: Record<string, string> = {
      breakfast: "breakfast",
      dessert: "dessert",
      side: "side dish",
      starter: "appetizer",
    };
    const type = categoryTypes[options.category.toLowerCase()];
    if (!type) return { recipes: [], hasMore: false };
    params.set("type", type);
  }
  const data = await request(params);
  const recipes = (data.results ?? []).flatMap((recipe) => {
    const normalized = normalizeRecipe(recipe);
    return normalized ? [normalized] : [];
  });
  const offset = options.page * 12;
  return { recipes, hasMore: typeof data.totalResults === "number" && data.totalResults > offset + recipes.length };
}

export async function getSpoonacularRecipeById(id: string) {
  if (!/^\d{1,12}$/.test(id)) throw new RecipeProviderError("Invalid Spoonacular recipe id.", 400, "invalid_recipe_id");
  const key = providerKey();
  if (!key) throw new RecipeProviderError("Spoonacular is not configured.", 503, "spoonacular_not_configured");
  const url = new URL(`https://api.spoonacular.com/recipes/${id}/information`);
  url.searchParams.set("apiKey", key);
  url.searchParams.set("includeNutrition", "false");
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(8_000), next: { revalidate: 900 } });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new RecipeProviderError("Spoonacular took too long to respond.", 504, "spoonacular_timeout");
    }
    throw new RecipeProviderError("Spoonacular could not be reached.", 502, "spoonacular_unavailable");
  }
  if (response.status === 401 || response.status === 403) {
    throw new RecipeProviderError("Spoonacular rejected its API key. Check your server configuration and account status.", 502, "spoonacular_auth_error");
  }
  if (response.status === 402 || response.status === 429) {
    throw new RecipeProviderError("Spoonacular's daily API quota is unavailable. Try again later or check your plan.", 429, "spoonacular_quota");
  }
  if (!response.ok) throw new RecipeProviderError("Spoonacular returned an error while loading a saved recipe.", 502, "spoonacular_error");
  let result: SpoonacularRecipe;
  try {
    result = await response.json() as SpoonacularRecipe;
  } catch {
    throw new RecipeProviderError("Spoonacular returned an unreadable response.", 502, "spoonacular_invalid_response");
  }
  return normalizeRecipe(result);
}
