"use client";

import { ArrowRight, Heart } from "lucide-react";
import { normalizeRecipeCard, RecipeCardData } from "@/lib/recipes/normalize";

type RecipeCardProps = {
  recipe: unknown;
  badge?: string;
  details?: string[];
  favorite: boolean;
  onView: (recipe: RecipeCardData) => void;
  onFavorite: (recipe: RecipeCardData) => void;
};

export default function RecipeCard({
  recipe,
  badge,
  details = [],
  favorite,
  onView,
  onFavorite,
}: RecipeCardProps) {
  const normalized = normalizeRecipeCard(recipe);
  if (!normalized) return null;

  const visibleDetails = [...new Set([
    normalized.cuisine,
    normalized.cookingMinutes ? `${normalized.cookingMinutes} min` : null,
    ...details,
  ].filter((detail): detail is string => Boolean(detail?.trim())))];

  return (
    <article className="recipe-card recipe-card-shared">
      <div className="recipe-card-info">
        <div className="recipe-card-label-row">
          {badge && <span className="recipe-card-badge">{badge}</span>}
          <button
            className={`favorite-button ${favorite ? "saved" : ""}`}
            type="button"
            aria-label={favorite ? `Remove ${normalized.title} from My Recipes` : `Save ${normalized.title} to My Recipes`}
            aria-pressed={favorite}
            onClick={() => onFavorite(normalized)}
          >
            <Heart size={18} fill={favorite ? "currentColor" : "none"} />
          </button>
        </div>
        <h3>{normalized.title}</h3>
        {visibleDetails.length > 0 && <p>{visibleDetails.join(" · ")}</p>}
        {normalized.ingredients.length > 0 && (
          <ul className="recipe-card-ingredients" aria-label="Recipe ingredients">
            {normalized.ingredients.map((ingredient, index) => (
              <li key={`${ingredient.name}-${index}`}>
                <span>{ingredient.name}</span>
                {ingredient.amount && <small>{ingredient.amount}</small>}
              </li>
            ))}
          </ul>
        )}
        <div className="recipe-card-actions">
          <button className="recipe-view-button" type="button" onClick={() => onView(normalized)}>
            View recipe <ArrowRight size={15} />
          </button>
        </div>
      </div>
    </article>
  );
}
