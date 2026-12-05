export type OnlineRecipe = {
  id: string;
  provider: "themealdb" | "spoonacular" | "google_search";
  name: string;
  cuisine: string | null;
  category: string | null;
  ingredients: { name: string; measure: string | null }[];
  instructions: string[];
  cookingMinutes: number | null;
  servings: number | null;
  sourceUrl: string | null;
  attributionUrl: string;
};

export type SavedRecipe = {
  id: string;
  title: string;
  kind: "published" | "ai_generated" | "savora";
  provider: string;
  sourceUrl: string | null;
  attributionUrl: string | null;
  image: string | null;
  description: string;
  cookingMinutes: number | null;
  servings: number | null;
  ingredients: { name: string; amount: string }[];
  instructions: string[];
  savedAt: string;
};
