export type OnboardingStatus = "not_started" | "completed" | "skipped";

export type UserPreferences = {
  onboardingStatus: OnboardingStatus;
  onboardingVersion: number;
  onboardingStep: number;
  completedAt: string | null;
  updatedAt: string | null;
  goals: string[];
  householdType: string;
  householdOther: string;
  lifestyle: string;
  householdSize: number;
  eatingStyle: string;
  dietaryRestrictions: string[];
  otherDietaryPreferences: string;
  cuisines: string[];
  dislikedIngredients: string;
  allergies: string[];
  otherAllergies: string;
  wellnessGoal: string;
  monthlyBudgetChoice: string;
  budgetAmount: string;
  cookingLevel: string;
  cookingTime: string;
  equipment: string[];
  shoppingFrequency: string;
  storageHabits: string[];
  reminderPreferences: string[];
  appearance: "light" | "dark" | "system";
  language: "en";
  currency: string;
  measurementUnit: "metric";
  country: string;
  phone: string;
};

export const DEFAULT_PREFERENCES: UserPreferences = {
  onboardingStatus: "not_started",
  onboardingVersion: 1,
  onboardingStep: 0,
  completedAt: null,
  updatedAt: null,
  goals: [],
  householdType: "",
  householdOther: "",
  lifestyle: "",
  householdSize: 2,
  eatingStyle: "",
  dietaryRestrictions: [],
  otherDietaryPreferences: "",
  cuisines: [],
  dislikedIngredients: "",
  allergies: [],
  otherAllergies: "",
  wellnessGoal: "",
  monthlyBudgetChoice: "",
  budgetAmount: "",
  cookingLevel: "",
  cookingTime: "",
  equipment: [],
  shoppingFrequency: "",
  storageHabits: [],
  reminderPreferences: [],
  appearance: "system",
  language: "en",
  currency: "INR",
  measurementUnit: "metric",
  country: "",
  phone: "",
};

const ALLOWED_CURRENCIES = new Set(["INR", "USD", "EUR", "GBP", "CAD", "AUD"]);
const ALLOWED_STATUSES = new Set<OnboardingStatus>(["not_started", "completed", "skipped"]);

function strings(value: unknown, limit = 30): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    .map(item => item.trim().slice(0, 100)).slice(0, limit);
}

export function normalizePreferences(
  value: unknown,
  legacy?: { dietaryPreferences?: unknown; allergies?: unknown; householdSize?: unknown },
): UserPreferences {
  const isStoredPreferences = Boolean(value && typeof value === "object");
  if (!isStoredPreferences) {
    const legacyDiet = typeof legacy?.dietaryPreferences === "string" ? legacy.dietaryPreferences.slice(0, 500) : "";
    const recognizedStyles = ["Vegetarian", "Vegan", "Eggetarian", "Non-vegetarian", "Pescatarian", "Jain", "No specific preference"];
    const matchedStyle = recognizedStyles.find(style => style.toLowerCase() === legacyDiet.trim().toLowerCase()) ?? "";
    return {
      ...DEFAULT_PREFERENCES,
      householdSize: typeof legacy?.householdSize === "number" && Number.isInteger(legacy.householdSize) && legacy.householdSize >= 1 && legacy.householdSize <= 12 ? legacy.householdSize : 2,
      eatingStyle: matchedStyle,
      otherDietaryPreferences: matchedStyle ? "" : legacyDiet,
      otherAllergies: typeof legacy?.allergies === "string" ? legacy.allergies.slice(0, 300) : "",
    };
  }
  const row = value as Record<string, unknown>;
  const status = row.onboardingStatus;
  const appearance = row.appearance;
  const currency = typeof row.currency === "string" && ALLOWED_CURRENCIES.has(row.currency) ? row.currency : "INR";
  return {
    ...DEFAULT_PREFERENCES,
    onboardingStatus: typeof status === "string" && ALLOWED_STATUSES.has(status as OnboardingStatus) ? status as OnboardingStatus : "not_started",
    onboardingVersion: typeof row.onboardingVersion === "number" && Number.isInteger(row.onboardingVersion) ? row.onboardingVersion : 1,
    onboardingStep: typeof row.onboardingStep === "number" && Number.isInteger(row.onboardingStep) && row.onboardingStep >= 0 && row.onboardingStep <= 12 ? row.onboardingStep : 0,
    completedAt: typeof row.completedAt === "string" ? row.completedAt : null,
    updatedAt: typeof row.updatedAt === "string" ? row.updatedAt : null,
    goals: strings(row.goals),
    householdType: typeof row.householdType === "string" ? row.householdType.slice(0, 80) : "",
    householdOther: typeof row.householdOther === "string" ? row.householdOther.slice(0, 80) : "",
    lifestyle: typeof row.lifestyle === "string" ? row.lifestyle.slice(0, 80) : "",
    householdSize: typeof row.householdSize === "number" && Number.isInteger(row.householdSize) && row.householdSize >= 1 && row.householdSize <= 12 ? row.householdSize : 2,
    eatingStyle: typeof row.eatingStyle === "string" ? row.eatingStyle.slice(0, 80) : "",
    dietaryRestrictions: strings(row.dietaryRestrictions),
    otherDietaryPreferences: typeof row.otherDietaryPreferences === "string" ? row.otherDietaryPreferences.slice(0, 500) : "",
    cuisines: strings(row.cuisines),
    dislikedIngredients: typeof row.dislikedIngredients === "string" ? row.dislikedIngredients.slice(0, 500) : "",
    allergies: strings(row.allergies),
    otherAllergies: typeof row.otherAllergies === "string" ? row.otherAllergies.slice(0, 300) : "",
    wellnessGoal: typeof row.wellnessGoal === "string" ? row.wellnessGoal.slice(0, 100) : "",
    monthlyBudgetChoice: typeof row.monthlyBudgetChoice === "string" ? row.monthlyBudgetChoice.slice(0, 80) : "",
    budgetAmount: typeof row.budgetAmount === "string" || typeof row.budgetAmount === "number" ? String(row.budgetAmount).slice(0, 20) : "",
    cookingLevel: typeof row.cookingLevel === "string" ? row.cookingLevel.slice(0, 80) : "",
    cookingTime: typeof row.cookingTime === "string" ? row.cookingTime.slice(0, 80) : "",
    equipment: strings(row.equipment),
    shoppingFrequency: typeof row.shoppingFrequency === "string" ? row.shoppingFrequency.slice(0, 80) : "",
    storageHabits: strings(row.storageHabits),
    reminderPreferences: strings(row.reminderPreferences),
    appearance: appearance === "light" || appearance === "dark" ? appearance : "system",
    language: "en",
    currency,
    measurementUnit: "metric",
    country: typeof row.country === "string" ? row.country.slice(0, 100) : "",
    phone: typeof row.phone === "string" ? row.phone.slice(0, 40) : "",
  };
}
