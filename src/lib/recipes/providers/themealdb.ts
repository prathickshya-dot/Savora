import { OnlineRecipe } from "@/lib/recipes/types";

type MealSummary = {
  idMeal?: string;
};

type MealDetails = {
  idMeal?: string;
  strMeal?: string;
  strArea?: string;
  strCategory?: string;
  strInstructions?: string;
  strSource?: string | null;
  [key: `strIngredient${number}`]: string | null | undefined;
  [key: `strMeasure${number}`]: string | null | undefined;
};

type MealResponse = { meals?: MealDetails[] | null };
type MealFilterResponse = { meals?: MealSummary[] | null };
type MealListResponse = { meals?: Record<string, string>[] | null };

export class RecipeProviderError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = "RecipeProviderError";
  }
}

const API_ROOT = "https://www.themealdb.com/api/json/v1";
const ATTRIBUTION_URL = "https://www.themealdb.com/";

function apiKey() {
  return process.env.THEMEALDB_API_KEY?.trim() || "1";
}

async function request<T>(path: string, params: Record<string, string>) {
  const url = new URL(`${API_ROOT}/${encodeURIComponent(apiKey())}/${path}`);
  Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));

  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(8_000), next: { revalidate: 900 } });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new RecipeProviderError("The recipe provider took too long to respond.", 504, "provider_timeout");
    }
    throw new RecipeProviderError("The recipe provider could not be reached.", 502, "provider_unavailable");
  }

  if (response.status === 429) {
    throw new RecipeProviderError("The recipe provider is temporarily rate-limiting requests.", 429, "provider_rate_limited");
  }
  if (!response.ok) {
    throw new RecipeProviderError("The recipe provider returned an error.", 502, "provider_error");
  }

  try {
    return await response.json() as T;
  } catch {
    throw new RecipeProviderError("The recipe provider returned an unreadable response.", 502, "provider_invalid_response");
  }
}

function validId(value: unknown): value is string {
  return typeof value === "string" && /^\d{1,12}$/.test(value);
}

function validProviderUrl(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function normalizeMeal(meal: MealDetails): OnlineRecipe | null {
  if (!validId(meal.idMeal) || typeof meal.strMeal !== "string" || !meal.strMeal.trim()) return null;

  const ingredients = Array.from({ length: 20 }, (_, index) => {
    const number = index + 1;
    return {
      name: meal[`strIngredient${number}`]?.trim() ?? "",
      measure: meal[`strMeasure${number}`]?.trim() || null,
    };
  }).filter(ingredient => ingredient.name);

  return {
    id: meal.idMeal,
    provider: "themealdb",
    name: meal.strMeal.trim(),
    cuisine: meal.strArea?.trim() || null,
    category: meal.strCategory?.trim() || null,
    ingredients,
    instructions: meal.strInstructions?.split(/\r?\n+/).map(step => step.trim()).filter(Boolean) ?? [],
    cookingMinutes: null,
    servings: null,
    sourceUrl: validProviderUrl(meal.strSource),
    attributionUrl: ATTRIBUTION_URL,
  };
}

export async function getTheMealDBRecipeById(id: string) {
  if (!validId(id)) throw new RecipeProviderError("Invalid recipe id.", 400, "invalid_recipe_id");
  const response = await request<MealResponse>("lookup.php", { i: id });
  return response.meals?.[0] ? normalizeMeal(response.meals[0]) : null;
}

async function getFilteredIds(filter: "i" | "a" | "c", value: string) {
  const data = await request<MealFilterResponse>("filter.php", { [filter]: value });
  return new Set((data.meals ?? []).flatMap(meal => validId(meal.idMeal) ? [meal.idMeal] : []));
}

export async function searchTheMealDB(options: {
  query: string;
  mode: "name" | "ingredient";
  cuisine: string;
  category: string;
  page: number;
}) {
  const filters: Promise<Set<string>>[] = [];
  let nameResults: Set<string> | null = null;

  if (options.query && options.mode === "name") {
    const data = await request<MealResponse>("search.php", { s: options.query });
    nameResults = new Set((data.meals ?? []).flatMap(meal => validId(meal.idMeal) ? [meal.idMeal] : []));
  }

  if (options.query && options.mode === "ingredient") {
    const ingredients = options.query.split(",").map(value => value.trim()).filter(Boolean);
    if (ingredients.length > 3) {
      throw new RecipeProviderError("Search up to three ingredients at a time.", 400, "too_many_ingredients");
    }
    filters.push(...ingredients.map(ingredient => getFilteredIds("i", ingredient.replace(/\s+/g, "_"))));
  }

  if (options.cuisine) filters.push(getFilteredIds("a", options.cuisine));
  if (options.category) filters.push(getFilteredIds("c", options.category));

  let matchedIds = nameResults;
  if (filters.length) {
    const sets = await Promise.all(filters);
    const filterMatches = sets.slice(1).reduce((matches, set) => new Set([...matches].filter(id => set.has(id))), sets[0]);
    matchedIds = matchedIds
      ? new Set([...matchedIds].filter(id => filterMatches.has(id)))
      : filterMatches;
  }

  if (!matchedIds?.size) return { recipes: [], hasMore: false };

  const start = options.page * 12;
  const ids = [...matchedIds].slice(start, start + 12);
  const details = await Promise.all(ids.map(async id => {
    const response = await request<MealResponse>("lookup.php", { i: id });
    return response.meals?.[0] ? normalizeMeal(response.meals[0]) : null;
  }));
  return {
    recipes: details.filter((meal): meal is OnlineRecipe => meal !== null),
    hasMore: matchedIds.size > start + 12,
  };
}

export async function getTheMealDBOptions() {
  const [areas, categories] = await Promise.all([
    request<MealListResponse>("list.php", { a: "list" }),
    request<MealListResponse>("list.php", { c: "list" }),
  ]);
  const uniqueSorted = (items: Record<string, string>[] | null | undefined, field: string) =>
    [...new Set((items ?? []).map(item => item[field]?.trim()).filter((value): value is string => Boolean(value)))].sort((a, b) => a.localeCompare(b));
  return {
    cuisines: uniqueSorted(areas.meals, "strArea"),
    categories: uniqueSorted(categories.meals, "strCategory"),
  };
}
