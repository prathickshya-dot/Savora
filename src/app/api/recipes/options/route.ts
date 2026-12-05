import { NextResponse } from "next/server";
import { getTheMealDBOptions, RecipeProviderError } from "@/lib/recipes/providers/themealdb";

export async function GET() {
  try {
    const options = await getTheMealDBOptions();
    return NextResponse.json(options, {
      headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" },
    });
  } catch (error) {
    if (error instanceof RecipeProviderError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    console.error("Recipe filter options failed", error);
    return NextResponse.json({ error: "Recipe filters could not be loaded.", code: "options_failed" }, { status: 500 });
  }
}
