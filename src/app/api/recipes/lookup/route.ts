import { NextResponse } from "next/server";
import { getTheMealDBRecipeById, RecipeProviderError } from "@/lib/recipes/providers/themealdb";
import { getSpoonacularRecipeById } from "@/lib/recipes/providers/spoonacular";

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const favorites = body && typeof body === "object" ? (body as { favorites?: unknown }).favorites : null;
  if (!Array.isArray(favorites) || favorites.length > 8) {
    return NextResponse.json({ error: "Request up to eight valid saved recipe ids." }, { status: 400 });
  }
  const favoriteIds: string[] = [];
  for (const id of favorites) {
    if (typeof id !== "string" || !/^(themealdb|spoonacular):\d{1,12}$/.test(id)) {
      return NextResponse.json({ error: "Request up to eight valid saved recipe ids." }, { status: 400 });
    }
    favoriteIds.push(id);
  }
  const results = await Promise.allSettled(favoriteIds.map(favoriteId => {
    const [provider, id] = favoriteId.split(":");
    return provider === "spoonacular" ? getSpoonacularRecipeById(id) : getTheMealDBRecipeById(id);
  }));
  const recipes = results.flatMap(result => result.status === "fulfilled" && result.value ? [result.value] : []);
  const missingIds = results.flatMap((result, index) => result.status === "fulfilled" && !result.value ? [favoriteIds[index]] : []);
  const failedIds = results.flatMap((result, index) => {
    if (result.status !== "rejected") return [];
    console.error(`Could not restore saved ${favoriteIds[index]} recipe`, result.reason);
    return [favoriteIds[index]];
  });
  return NextResponse.json({
    recipes,
    missingIds,
    failedIds,
    ...(failedIds.length ? {
      warning: failedIds.some(id => id.startsWith("spoonacular:")) && results.some(result => result.status === "rejected" && result.reason instanceof RecipeProviderError && result.reason.code === "spoonacular_not_configured")
        ? "Add SPOONACULAR_API_KEY to restore legacy Spoonacular favorites."
        : `Could not load ${failedIds.length} saved recipe${failedIds.length === 1 ? "" : "s"} from a recipe provider.`,
    } : {}),
  }, {
    headers: { "Cache-Control": "public, s-maxage=900, stale-while-revalidate=3600" },
  });
}
