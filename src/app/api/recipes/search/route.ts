import { NextRequest, NextResponse } from "next/server";
import { RecipeProviderError, searchTheMealDB } from "@/lib/recipes/providers/themealdb";
import { searchSpoonacular } from "@/lib/recipes/providers/spoonacular";

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  const modeValue = request.nextUrl.searchParams.get("mode") ?? "name";
  const cuisine = request.nextUrl.searchParams.get("cuisine") ?? "";
  const category = request.nextUrl.searchParams.get("category") ?? "";
  const pageValue = request.nextUrl.searchParams.get("page") ?? "0";
  const page = Number(pageValue);

  if (query.length > 80) {
    return NextResponse.json({ error: "Search text must be 80 characters or fewer.", code: "query_too_long" }, { status: 400 });
  }
  if (!/^\d+$/.test(pageValue) || !Number.isSafeInteger(page) || page < 0 || page > 1000) {
    return NextResponse.json({ error: "Invalid recipe result page.", code: "invalid_page" }, { status: 400 });
  }
  if (modeValue !== "name" && modeValue !== "ingredient") {
    return NextResponse.json({ error: "Unsupported recipe search mode.", code: "invalid_mode" }, { status: 400 });
  }
  if (modeValue === "ingredient" && query.split(",").filter(value => value.trim()).length > 3) {
    return NextResponse.json({ error: "Search up to three ingredients at a time.", code: "too_many_ingredients" }, { status: 400 });
  }
  if (cuisine && (cuisine.length > 60 || !/^[\p{L}\p{M} ,'-]+$/u.test(cuisine))) {
    return NextResponse.json({ error: "Invalid cuisine filter.", code: "invalid_cuisine" }, { status: 400 });
  }
  if (category && (category.length > 60 || !/^[\p{L}\p{M} '-]+$/u.test(category))) {
    return NextResponse.json({ error: "Invalid category filter.", code: "invalid_category" }, { status: 400 });
  }
  if (!query && !cuisine && !category) {
    return NextResponse.json({ error: "Enter a recipe or ingredient search, or choose a cuisine or category.", code: "search_required" }, { status: 400 });
  }
  if (modeValue === "ingredient" && !query) {
    return NextResponse.json({ error: "Enter at least one ingredient.", code: "ingredient_required" }, { status: 400 });
  }

  try {
    const options = { query, mode: modeValue as "name" | "ingredient", cuisine, category, page };
    const providerResults = await Promise.allSettled([
      searchTheMealDB(options),
      ...(process.env.SPOONACULAR_API_KEY?.trim() ? [searchSpoonacular(options)] : []),
    ]);
    const successful = providerResults.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
    const failed = providerResults.flatMap((result) => result.status === "rejected" ? [result.reason] : []);
    if (!successful.length) {
      const firstError = failed[0];
      if (firstError instanceof RecipeProviderError) {
        return NextResponse.json({ error: firstError.message, code: firstError.code }, { status: firstError.status });
      }
      throw firstError;
    }
    const unique = new Map<string, (typeof successful)[number]["recipes"][number]>();
    successful.forEach((result) => result.recipes.forEach((recipe) => {
      const key = recipe.name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      if (!unique.has(key)) unique.set(key, recipe);
    }));
    const recipes = [...unique.values()];
    const result = { recipes, hasMore: successful.some((provider) => provider.hasMore) };
    return NextResponse.json(
      {
        providers: ["TheMealDB", ...(process.env.SPOONACULAR_API_KEY?.trim() ? ["Spoonacular"] : [])],
        ...result,
        count: result.recipes.length,
        providerWarning: failed.length && successful.length ? "One recipe source was unavailable; showing results from the source that responded." : null,
      },
      { headers: { "Cache-Control": "public, s-maxage=900, stale-while-revalidate=3600" } },
    );
  } catch (error) {
    if (error instanceof RecipeProviderError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    console.error("Recipe provider search failed", error);
    return NextResponse.json({ error: "Recipe search failed unexpectedly.", code: "search_failed" }, { status: 500 });
  }
}
