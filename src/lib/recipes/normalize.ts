import type { SavedRecipe } from "@/lib/recipes/types";

export type RecipeCardData = {
  id: string;
  title: string;
  ingredients: { name: string; amount: string }[];
  cuisine: string | null;
  cookingMinutes: number | null;
  source: string | null;
};

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function positiveNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

function identifier(value: unknown): string | null {
  return text(value) ?? (typeof value === "number" && Number.isSafeInteger(value) ? String(value) : null);
}

function ingredientRows(source: Record<string, unknown>) {
  const rows = Array.isArray(source.ingredients)
    ? source.ingredients
    : Array.isArray(source.extendedIngredients) ? source.extendedIngredients : null;
  if (rows) {
    return rows.flatMap(ingredient => {
      if (typeof ingredient === "string") {
        const name = text(ingredient);
        return name ? [{ name, amount: "" }] : [];
      }
      const row = record(ingredient);
      if (!row) return [];
      const name = text(row.name) ?? text(row.food) ?? text(row.text) ?? text(row.label);
      if (!name) return [];
      const quantity = typeof row.quantity === "number" && Number.isFinite(row.quantity) ? String(row.quantity) : text(row.quantity);
      const unit = text(row.unit);
      const amount = text(row.amount) ?? text(row.measure) ?? text(row.original)
        ?? (quantity ? [quantity, unit].filter(Boolean).join(" ") : null);
      return [{ name, amount: amount ?? "" }];
    });
  }
  if (Array.isArray(source.ingredientLines)) {
    return source.ingredientLines.flatMap(line => {
      const name = text(line);
      return name ? [{ name, amount: "" }] : [];
    });
  }
  return Array.from({ length: 20 }, (_, index) => {
    const number = index + 1;
    const name = text(source[`strIngredient${number}`]);
    const amount = text(source[`strMeasure${number}`]);
    return name ? [{ name, amount: amount ?? "" }] : [];
  }).flat();
}

export function normalizeRecipeCard(value: unknown): RecipeCardData | null {
  const outer = record(value);
  if (!outer) return null;
  const nested = record(outer.recipe);
  const source = nested ? { ...outer, ...nested } : outer;
  const title = text(source.title) ?? text(source.name) ?? text(source.label) ?? text(source.strMeal);
  if (!title) return null;

  const id = identifier(source.id) ?? identifier(source.idMeal) ?? text(source.uri) ?? `recipe:${title.toLowerCase()}`;
  const cuisineValue = source.cuisine ?? source.strArea ?? source.cuisineType ?? source.cuisines;
  const cuisine = Array.isArray(cuisineValue) ? text(cuisineValue[0]) : text(cuisineValue);

  return {
    id,
    title,
    ingredients: ingredientRows(source),
    cuisine,
    cookingMinutes: positiveNumber(source.cookingMinutes) ?? positiveNumber(source.readyInMinutes),
    source: text(source.provider) ?? text(source.source) ?? text(source.strSource),
  };
}

export function normalizeSavedRecipe(value: unknown, index: number): SavedRecipe {
  const source = record(value) ?? {};
  const card = normalizeRecipeCard(source);
  const provider = text(source.provider) ?? text(source.source) ?? "Saved recipe";
  const rawId = identifier(source.id) ?? identifier(source.recipeId) ?? identifier(source.idMeal);
  const providerKey = provider.toLowerCase().includes("spoon") ? "spoonacular"
    : provider.toLowerCase() === "themealdb" || text(source.idMeal) ? "themealdb"
      : null;
  const id = rawId
    ? providerKey && !rawId.startsWith(`${providerKey}:`) && !/^(local|ai):/.test(rawId) ? `${providerKey}:${rawId}` : rawId
    : `legacy:saved-${index + 1}`;
  const kind = source.kind === "published" || source.kind === "ai_generated" || source.kind === "savora"
    ? source.kind
    : id.startsWith("ai:") ? "ai_generated" : "published";
  const ingredients = ingredientRows(source);
  const instructions = Array.isArray(source.instructions)
    ? source.instructions.filter((step): step is string => typeof step === "string" && Boolean(step.trim())).map(step => step.trim())
    : typeof source.strInstructions === "string"
      ? source.strInstructions.split(/\r?\n+/).map(step => step.trim()).filter(Boolean)
      : [];
  const normalizedKind: SavedRecipe["kind"] = kind;

  return {
    id,
    title: card?.title ?? "",
    kind: normalizedKind,
    provider,
    sourceUrl: text(source.sourceUrl),
    attributionUrl: text(source.attributionUrl),
    image: text(source.image),
    description: text(source.description) ?? "",
    cookingMinutes: card?.cookingMinutes ?? null,
    servings: positiveNumber(source.servings),
    ingredients,
    instructions,
    savedAt: text(source.savedAt) ?? "",
  };
}
