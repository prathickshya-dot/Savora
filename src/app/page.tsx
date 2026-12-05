"use client";
import SavoraPushNotifications from "@/app/components/SavoraPushNotifications";

import { Dispatch, FormEvent, SetStateAction, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "framer-motion";
import Image from "next/image";
import { BrowserMultiFormatReader } from "@zxing/browser";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import {
  ArrowLeft, ArrowRight, Bot, BookOpen, CalendarDays, Camera, Check, ChevronDown, CircleUserRound, Copy, Download, Edit3, Eye, EyeOff,
  CookingPot, ExternalLink, FileImage, Heart, Leaf, ListChecks, LoaderCircle,
  ImagePlus, LogOut, Minus, Moon, Plus, Refrigerator, RefreshCw, Search, Send, Settings, ShoppingBasket, Sparkles, Sun,
  CircleHelp, Info, ShieldCheck, UserRound,
  Trash2, Upload, Wallet, X,
} from "lucide-react";
import { Recipe, recipes } from "@/lib/recipes";
import { OnlineRecipe, SavedRecipe } from "@/lib/recipes/types";
import { normalizeSavedRecipe } from "@/lib/recipes/normalize";
import RecipeCard from "@/app/components/RecipeCard";
import Personalization from "@/app/components/Personalization";
import { DEFAULT_PREFERENCES, normalizePreferences, UserPreferences } from "@/lib/preferences";
import {
  categorizeReceiptItem, createReminderSuggestion, findFoodKeeperMatch, getFoodKeeperMetadata, getFoodKeeperProductById,
  getStorageReference, isFoodKeeperReferenceCompatible,
  makeReceiptFingerprint, parseIndianReceiptDate, parseReceiptLines, parseReceiptTotal, parseReceiptTotals, reconcileReceiptLines, searchFoodKeeperReferences,
  suggestStorage, StorageLocation, ReceiptDateKind, receiptIsUnpaid, needsFoodReview, currentMonthExpenseTotal, receiptReadyForAutoImport, receiptHasImportableGroceries,
} from "@/lib/autofresh";
import { preprocessReceiptForOcr, prepareReceiptForAi } from "@/lib/receipt-image";

function subscribeBudgetDate(callback: () => void) {
  const timer = window.setInterval(callback, 30000);
  return () => window.clearInterval(timer);
}
function getBudgetDate() { return localDateKey(new Date()); }
function getServerBudgetDate() { return ""; }

type InventoryItem = {
  id: string; name: string; normalizedName?: string; receiptSourceLine?: string; quantity: number | null; unit: string; location: string;
  useBy: string; cost: number | null; addedAt: string; category?: string;
  purchaseDate?: string; shelfLife?: number; notes?: string;
  brand?: string; packageSize?: string; barcode?: string; receiptFingerprint?: string; dateKind?: ReceiptDateKind;
  actualPackageDate?: string; estimatedReminderDate?: string; referenceDuration?: string;
  referenceSource?: string; referenceId?: string; referenceUrl?: string; storageAssumptions?: string;
  unitPrice?: number | null; productVariant?: string; extractionConfidence?: "high" | "medium" | "low";
};
type ShoppingItem = { id: string; name: string; quantity: number; unit: string; checked: boolean; displayQuantity?: string };
type Expense = { id: string; name: string; amount: number; date: string; receiptId?: string };
type ReceiptRow = {
  id: string; sourceLine: string; name: string; brand: string; variant?: string; quantity: number | null; unit: string;
  packageSize: string; barcode: string; catalogMatch: string; price: number | null; unitPrice?: number | null;
  confidence?: "high" | "medium" | "low"; include: boolean; category: string; location: StorageLocation;
  actualPackageDate: string; reminderDate: string; dateKind: ReceiptDateKind; duration: string;
  referenceSource: string; referenceId: string; sourceUrl: string; assumptions: string;
  referenceProductId?: string;
};
type ReceiptImport = { fingerprint: string; importedAt: string; purchaseDate: string; total: number | null; itemCount: number; undoneAt?: string };
type View = "Today" | "Kitchen" | "Scan" | "Recipes" | "Shop" | "Budget" | "Planner" | "Profile" | "Account" | "Settings" | "Help" | "About" | "Privacy" | "Legal" | "Preferences";
type AuthMode = "sign-in" | "create-account" | "reset";
type MealCategory = "Breakfast" | "Lunch" | "Evening snacks" | "Dinner";
type PlannedMeal = { id: string; date: string; category: MealCategory; recipe: SavedRecipe };
type AppData = { inventory: InventoryItem[]; shopping: ShoppingItem[]; expenses: Expense[]; budget: number; favorites: string[]; savedRecipes: SavedRecipe[]; dietaryPreferences: string; allergies: string; householdSize: number; plannedMeals: PlannedMeal[]; preferences: UserPreferences; receiptImports: ReceiptImport[] };
type ChatMessage = { role: "user" | "assistant"; text: string; recipeCard?: SavedRecipe };
type GeneratedRecipe = { name: string; description: string; servings: number; cookingMinutes: number; ingredients: { name: string; amount: string }[]; instructions: string[] };
type WeeklyPlanMeal = { category: MealCategory; title: string; cookingMinutes: number; servings: number; ingredients: { name: string; amount: string }[]; instructions: string[] };
type WeeklyPlan = { days: { date: string; day: string; meals: WeeklyPlanMeal[] }[] };
type RecognizedIngredient = { name: string; amount: string; confidence: "high" | "medium" | "low"; include: boolean };
const mealCategories: MealCategory[] = ["Breakfast", "Lunch", "Evening snacks", "Dinner"];

function localDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function startOfWeek(date: Date) {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return monday;
}

function addDays(date: Date, count: number) {
  const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  result.setDate(result.getDate() + count);
  return result;
}

function normalizePlannedMeals(value: unknown): PlannedMeal[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item, index) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (typeof row.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row.date)
      || !mealCategories.includes(row.category as MealCategory)) return [];
    const recipe = normalizeSavedRecipe(row.recipe, index);
    if (!recipe.title || !recipe.ingredients.length || !recipe.instructions.length) return [];
    return [{ id: typeof row.id === "string" && row.id ? row.id : `planned:${index}`, date: row.date, category: row.category as MealCategory, recipe }];
  });
}

function normalizeReceiptImports(value: unknown): ReceiptImport[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap(item => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (typeof row.fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(row.fingerprint)) return [];
    return [{
      fingerprint: row.fingerprint,
      importedAt: typeof row.importedAt === "string" ? row.importedAt : "",
      purchaseDate: typeof row.purchaseDate === "string" ? row.purchaseDate : "",
      total: typeof row.total === "number" && Number.isFinite(row.total) && row.total >= 0 ? row.total : null,
      itemCount: typeof row.itemCount === "number" && Number.isInteger(row.itemCount) && row.itemCount >= 0 ? row.itemCount : 0,
      undoneAt: typeof row.undoneAt === "string" ? row.undoneAt : "",
    }];
  });
}

function isWeeklyPlan(value: unknown): value is WeeklyPlan {
  if (!value || typeof value !== "object" || !Array.isArray((value as { days?: unknown }).days)) return false;
  const days = (value as { days: unknown[] }).days;
  return days.length >= 1 && days.length <= 7 && days.every(day => {
    if (!day || typeof day !== "object") return false;
    const row = day as Record<string, unknown>;
    if (typeof row.day !== "string" || !row.day.trim() || typeof row.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row.date)
      || !Array.isArray(row.meals) || row.meals.length < 1 || row.meals.length > 4) return false;
    return row.meals.every(meal => {
      if (!meal || typeof meal !== "object") return false;
      const item = meal as Record<string, unknown>;
      return mealCategories.includes(item.category as MealCategory)
        && typeof item.title === "string" && Boolean(item.title.trim())
        && typeof item.cookingMinutes === "number" && item.cookingMinutes > 0
        && typeof item.servings === "number" && item.servings > 0
        && Array.isArray(item.ingredients) && item.ingredients.length > 0 && item.ingredients.length <= 30
        && item.ingredients.every(ingredient => ingredient && typeof ingredient === "object"
          && typeof (ingredient as Record<string, unknown>).name === "string"
          && Boolean(((ingredient as Record<string, unknown>).name as string).trim())
          && typeof (ingredient as Record<string, unknown>).amount === "string")
        && Array.isArray(item.instructions) && item.instructions.length > 0 && item.instructions.length <= 20
        && item.instructions.every(step => typeof step === "string" && Boolean(step.trim()));
    });
  });
}

const EMPTY: AppData = { inventory: [], shopping: [], expenses: [], budget: 0, favorites: [], savedRecipes: [], dietaryPreferences: "", allergies: "", householdSize: 2, plannedMeals: [], preferences: DEFAULT_PREFERENCES, receiptImports: [] };
const AI_CONSENT_VERSION = "accepted-v3";
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const cloudAuthConfigured = Boolean(supabaseUrl && supabaseAnonKey);

function normalized(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}

const ingredientAliases: Record<string, string> = {
  aubergine: "eggplant",
  brinjal: "eggplant",
  eggplant: "eggplant",
  cilantro: "coriander",
  coriander: "coriander",
  curd: "yogurt",
  yoghurt: "yogurt",
  yogurt: "yogurt",
  "lady s finger": "okra",
  "ladys finger": "okra",
  okra: "okra",
};

function ingredientKey(name: string) {
  const key = normalized(name);
  return ingredientAliases[key] ?? key;
}

function onlineSavedRecipe(recipe: OnlineRecipe): SavedRecipe {
  return {
    id: `${recipe.provider}:${recipe.id}`,
    title: recipe.name,
    kind: "published",
    provider: recipe.provider === "spoonacular" ? "Spoonacular" : recipe.provider === "google_search" ? "Google Search grounding" : "TheMealDB",
    sourceUrl: recipe.sourceUrl,
    attributionUrl: recipe.attributionUrl,
    image: null,
    description: "",
    cookingMinutes: recipe.cookingMinutes,
    servings: recipe.servings,
    ingredients: recipe.ingredients.map(item => ({ name: item.name, amount: item.measure ?? "" })),
    instructions: recipe.instructions,
    savedAt: new Date().toISOString(),
  };
}

function generatedSavedRecipe(recipe: GeneratedRecipe, id = `ai:${crypto.randomUUID()}`): SavedRecipe {
  return {
    id,
    title: recipe.name,
    kind: "ai_generated",
    provider: "Savora AI",
    sourceUrl: null,
    attributionUrl: null,
    image: null,
    description: recipe.description,
    cookingMinutes: recipe.cookingMinutes,
    servings: recipe.servings,
    ingredients: recipe.ingredients,
    instructions: recipe.instructions,
    savedAt: new Date().toISOString(),
  };
}

function plannedSavedRecipe(day: string, meal: WeeklyPlanMeal): SavedRecipe {
  return {
    id: `ai-plan:${crypto.randomUUID()}`,
    title: meal.title,
    kind: "ai_generated",
    provider: "Savora AI meal plan",
    sourceUrl: null,
    attributionUrl: null,
    image: null,
    description: `Planned for ${day}. AI-generated, not a published recipe.`,
    cookingMinutes: meal.cookingMinutes,
    servings: meal.servings,
    ingredients: meal.ingredients,
    instructions: meal.instructions,
    savedAt: new Date().toISOString(),
  };
}

function localSavedRecipe(recipe: Recipe): SavedRecipe {
  return {
    id: `local:${recipe.id}`,
    title: recipe.name,
    kind: "savora",
    provider: "Savora kitchen recipe",
    sourceUrl: null,
    attributionUrl: null,
    image: null,
    description: "",
    cookingMinutes: recipe.time,
    servings: recipe.servings,
    ingredients: recipe.ingredients.map(item => ({ name: item.name, amount: `${item.quantity} ${item.unit}` })),
    instructions: recipe.steps,
    savedAt: new Date().toISOString(),
  };
}

function mergeSavedRecipeMetadata(saved: SavedRecipe, restored: SavedRecipe): SavedRecipe {
  return {
    ...saved,
    title: saved.title.trim() || restored.title,
    image: saved.image ?? restored.image,
    provider: saved.provider === "Saved recipe" ? restored.provider : saved.provider,
    sourceUrl: saved.sourceUrl ?? restored.sourceUrl,
    attributionUrl: saved.attributionUrl ?? restored.attributionUrl,
    cookingMinutes: saved.cookingMinutes ?? restored.cookingMinutes,
    servings: saved.servings ?? restored.servings,
    ingredients: saved.ingredients.length ? saved.ingredients : restored.ingredients,
    instructions: saved.instructions.length ? saved.instructions : restored.instructions,
  };
}

function formatQuantity(quantity: number) {
  return String(Number(quantity.toFixed(2)));
}

function toBase(quantity: number, unit: string) {
  const u = normalized(unit);
  const conversions: Record<string, { unit: string; factor: number }> = {
    g: { unit: "g", factor: 1 }, gram: { unit: "g", factor: 1 }, grams: { unit: "g", factor: 1 },
    kg: { unit: "g", factor: 1000 }, kilogram: { unit: "g", factor: 1000 }, kilograms: { unit: "g", factor: 1000 },
    ml: { unit: "ml", factor: 1 }, milliliter: { unit: "ml", factor: 1 }, milliliters: { unit: "ml", factor: 1 },
    l: { unit: "ml", factor: 1000 }, litre: { unit: "ml", factor: 1000 }, liter: { unit: "ml", factor: 1000 },
    tsp: { unit: "ml", factor: 5 }, teaspoon: { unit: "ml", factor: 5 }, teaspoons: { unit: "ml", factor: 5 },
    tbsp: { unit: "ml", factor: 15 }, tablespoon: { unit: "ml", factor: 15 }, tablespoons: { unit: "ml", factor: 15 },
    pc: { unit: "pcs", factor: 1 }, pcs: { unit: "pcs", factor: 1 }, piece: { unit: "pcs", factor: 1 },
    pieces: { unit: "pcs", factor: 1 }, each: { unit: "pcs", factor: 1 },
    slice: { unit: "slices", factor: 1 }, slices: { unit: "slices", factor: 1 },
  };
  const conversion = conversions[u] ?? { unit: u, factor: 1 };
  return { quantity: quantity * conversion.factor, unit: conversion.unit, factor: conversion.factor };
}

function inventoryAmount(items: InventoryItem[], ingredient: { name: string; quantity: number; unit: string }) {
  return items.reduce((total, item) => {
    if (item.quantity === null || ingredientKey(item.name) !== ingredientKey(ingredient.name)) return total;
    const stock = toBase(item.quantity, item.unit);
    const needed = toBase(ingredient.quantity, ingredient.unit);
    return stock.unit === needed.unit ? total + stock.quantity : total;
  }, 0);
}

function readData(key: string): AppData {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return EMPTY;
    const parsed: Partial<AppData> = JSON.parse(raw);
    return {
      inventory: Array.isArray(parsed.inventory) ? parsed.inventory : [],
      shopping: Array.isArray(parsed.shopping) ? parsed.shopping : [],
      expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
      budget: Number.isFinite(parsed.budget) ? parsed.budget! : 0,
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites.filter((item): item is string => typeof item === "string") : [],
      savedRecipes: Array.isArray(parsed.savedRecipes) ? parsed.savedRecipes.map((item, index) => normalizeSavedRecipe(item, index)) : [],
      dietaryPreferences: typeof parsed.dietaryPreferences === "string" ? parsed.dietaryPreferences.slice(0, 500) : "",
      allergies: typeof parsed.allergies === "string" ? parsed.allergies.slice(0, 500) : "",
      householdSize: Number.isInteger(parsed.householdSize) && parsed.householdSize! >= 1 && parsed.householdSize! <= 12 ? parsed.householdSize! : 2,
      plannedMeals: normalizePlannedMeals(parsed.plannedMeals),
      preferences: normalizePreferences(parsed.preferences, { dietaryPreferences: parsed.dietaryPreferences, allergies: parsed.allergies, householdSize: parsed.householdSize }),
      receiptImports: normalizeReceiptImports(parsed.receiptImports),
    };
  } catch {
    return EMPTY;
  }
}

function normalizeData(value: unknown): AppData {
  if (!value || typeof value !== "object") return EMPTY;
  const parsed = value as Partial<AppData>;
  return {
    inventory: Array.isArray(parsed.inventory) ? parsed.inventory : [],
    shopping: Array.isArray(parsed.shopping) ? parsed.shopping : [],
    expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
    budget: Number.isFinite(parsed.budget) ? parsed.budget! : 0,
    favorites: Array.isArray(parsed.favorites) ? parsed.favorites.filter((item): item is string => typeof item === "string") : [],
    savedRecipes: Array.isArray(parsed.savedRecipes) ? parsed.savedRecipes.map((item, index) => normalizeSavedRecipe(item, index)) : [],
    dietaryPreferences: typeof parsed.dietaryPreferences === "string" ? parsed.dietaryPreferences.slice(0, 500) : "",
    allergies: typeof parsed.allergies === "string" ? parsed.allergies.slice(0, 500) : "",
    householdSize: Number.isInteger(parsed.householdSize) && parsed.householdSize! >= 1 && parsed.householdSize! <= 12 ? parsed.householdSize! : 2,
    plannedMeals: normalizePlannedMeals(parsed.plannedMeals),
    preferences: normalizePreferences(parsed.preferences, { dietaryPreferences: parsed.dietaryPreferences, allergies: parsed.allergies, householdSize: parsed.householdSize }),
    receiptImports: normalizeReceiptImports(parsed.receiptImports),
  };
}

export default function Home() {
  const [showSplash, setShowSplash] = useState(false);

useEffect(() => {
  let hideTimer: number;

  const startTimer = window.setTimeout(() => {
    setShowSplash(true);

    hideTimer = window.setTimeout(() => {
      setShowSplash(false);
    }, 2800);
  }, 100);

  return () => {
    window.clearTimeout(startTimer);
    window.clearTimeout(hideTimer);
  };
}, []);
  const [view, setView] = useState<View>("Today");
  const [authenticated, setAuthenticated] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [localSession, setLocalSession] = useState(false);
  const [userEmail, setUserEmail] = useState("");
  const [userId, setUserId] = useState("");
  const [userName, setUserName] = useState("");
  const [userCreatedAt, setUserCreatedAt] = useState("");
  const [emailVerified, setEmailVerified] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>("sign-in");
  const [authMessage, setAuthMessage] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [accountBusy, setAccountBusy] = useState(false);
  const [accountMessage, setAccountMessage] = useState("");
  const [profileNameDraft, setProfileNameDraft] = useState("");
  const [emailDraft, setEmailDraft] = useState("");
  const [phoneDraft, setPhoneDraft] = useState("");
  const [countryDraft, setCountryDraft] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [preferenceError, setPreferenceError] = useState("");
  const [preferenceSaving, setPreferenceSaving] = useState(false);
  const [pendingPreferenceDestination, setPendingPreferenceDestination] = useState<View | null>(null);
  const [preferenceReturnView, setPreferenceReturnView] = useState<View>("Today");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState("");
  const [confirmPasswordVisible, setConfirmPasswordVisible] = useState(false);
  const [supabase, setSupabase] = useState<SupabaseClient | null>(null);
  const [data, setDataInternal] = useState<AppData>(EMPTY);
  const [loadedFor, setLoadedFor] = useState("");
  const [cloudStatus, setCloudStatus] = useState<"saved" | "syncing" | "offline" | "error">("saved");
  const [hasUnsyncedChanges, setHasUnsyncedChanges] = useState(false);
  const [syncConflict, setSyncConflict] = useState(false);
  const [retrySync, setRetrySync] = useState(0);
  const [dark, setDark] = useState(false);
  const [themeReadyFor, setThemeReadyFor] = useState("");
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState("");
  const [search, setSearch] = useState("");
  const [filterLocation, setFilterLocation] = useState("All");
  const [filterCategory, setFilterCategory] = useState("All");
  const [sortInventory, setSortInventory] = useState("expiry");
  const [showItemForm, setShowItemForm] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [selectedRecipe, setSelectedRecipe] = useState<Recipe | null>(null);
  const [selectedOnlineRecipe, setSelectedOnlineRecipe] = useState<OnlineRecipe | null>(null);
  const [selectedSavedRecipe, setSelectedSavedRecipe] = useState<SavedRecipe | null>(null);
  const [legacyOnlineRecipes, setLegacyOnlineRecipes] = useState<OnlineRecipe[]>([]);
  const [favoriteLookupBusy, setFavoriteLookupBusy] = useState(false);
  const [favoriteLookupError, setFavoriteLookupError] = useState("");
  const [servings, setServings] = useState(2);
  const [cookStep, setCookStep] = useState<number | null>(null);
  const [barcode, setBarcode] = useState("");
  const [scanBusy, setScanBusy] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [scanSheetOpen, setScanSheetOpen] = useState(false);
  const [product, setProduct] = useState<{ name: string; brand?: string; source?: string } | null>(null);
  const [receiptRows, setReceiptRows] = useState<ReceiptRow[]>([]);
  const [receiptBusy, setReceiptBusy] = useState(false);
  const [receiptEnhanceBusy, setReceiptEnhanceBusy] = useState(false);
  const [receiptSaveBusy, setReceiptSaveBusy] = useState(false);
  const [receiptAutoSaved, setReceiptAutoSaved] = useState(false);
  const [receiptUndoBusy, setReceiptUndoBusy] = useState(false);
  const [receiptError, setReceiptError] = useState("");
  const [receiptAiConsent, setReceiptAiConsent] = useState(false);
  const [receiptOcrText, setReceiptOcrText] = useState("");
  const [receiptPurchaseDate, setReceiptPurchaseDate] = useState("");
  const [receiptTotal, setReceiptTotal] = useState("");
  const [receiptMerchant, setReceiptMerchant] = useState("");
  const [receiptFingerprint, setReceiptFingerprint] = useState("");
  const [receiptBulkStorage, setReceiptBulkStorage] = useState<StorageLocation>("Fridge");
  const [foodKeeperQuery, setFoodKeeperQuery] = useState("");
  const [ingredientName, setIngredientName] = useState("");
  const [recipeMode, setRecipeMode] = useState<"Explore" | "Kitchen" | "Saved">("Explore");
  const [recipeSearchMode, setRecipeSearchMode] = useState<"name" | "ingredient">("name");
  const [recipeCuisine, setRecipeCuisine] = useState("");
  const [recipeCategory, setRecipeCategory] = useState("");
  const [recipeFilterOptions, setRecipeFilterOptions] = useState<{ cuisines: string[]; categories: string[] }>({ cuisines: [], categories: [] });
  const [recipeFilterOptionsLoaded, setRecipeFilterOptionsLoaded] = useState(false);
  const [recipeFilterOptionsError, setRecipeFilterOptionsError] = useState("");
  const [onlineRecipes, setOnlineRecipes] = useState<OnlineRecipe[]>([]);
  const [onlineSearchStatus, setOnlineSearchStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [onlineSearchError, setOnlineSearchError] = useState("");
  const [onlineProviderWarning, setOnlineProviderWarning] = useState("");
  const [onlineHasMore, setOnlineHasMore] = useState(false);
  const [onlinePage, setOnlinePage] = useState(0);
  const [onlineLoadingMore, setOnlineLoadingMore] = useState(false);
  const [onlineMoreError, setOnlineMoreError] = useState("");
  const [recipeRetry, setRecipeRetry] = useState(0);
  const [kitchenRetry, setKitchenRetry] = useState(0);
  const [kitchenResponse, setKitchenResponse] = useState<{
    key: string;
    recipes: SavedRecipe[];
    error: string;
  } | null>(null);
  const [recentRecipeSearches, setRecentRecipeSearches] = useState<string[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState("");
  const [chatReadyFor, setChatReadyFor] = useState("");
  const [aiDataConsent, setAiDataConsent] = useState(false);
  const [generatedRecipe, setGeneratedRecipe] = useState<GeneratedRecipe | null>(null);
  const [recipeGenerating, setRecipeGenerating] = useState(false);
  const [recipeGenerationError, setRecipeGenerationError] = useState("");
  const [groundedRecipes, setGroundedRecipes] = useState<OnlineRecipe[]>([]);
  const [groundedSearchBusy, setGroundedSearchBusy] = useState(false);
  const [groundedSearchError, setGroundedSearchError] = useState("");
  const [groundedSearchDone, setGroundedSearchDone] = useState(false);
  const [weeklyPlan, setWeeklyPlan] = useState<WeeklyPlan | null>(null);
  const [weeklyPlanBusy, setWeeklyPlanBusy] = useState(false);
  const [weeklyPlanError, setWeeklyPlanError] = useState("");
  const [dietaryPreferencesDraft, setDietaryPreferencesDraft] = useState("");
  const [plannerWeekStart, setPlannerWeekStart] = useState("");
  const [plannerDate, setPlannerDate] = useState("");
  const [plannerCategory, setPlannerCategory] = useState<MealCategory>("Dinner");
  const [plannerServings, setPlannerServings] = useState("2");
  const [plannerTitle, setPlannerTitle] = useState("");
  const [plannerIngredients, setPlannerIngredients] = useState("");
  const [plannerInstructions, setPlannerInstructions] = useState("");
  const [plannerCookingMinutes, setPlannerCookingMinutes] = useState("30");
  const [plannerRecipeSource, setPlannerRecipeSource] = useState("");
  const [plannerEditingId, setPlannerEditingId] = useState<string | null>(null);
  const [plannerPreviewTarget, setPlannerPreviewTarget] = useState<{ date: string; category: MealCategory } | null>(null);
  const [plannerFormOpen, setPlannerFormOpen] = useState(false);
  const [plannerAllergiesDraft, setPlannerAllergiesDraft] = useState("");
  const [plannerHouseholdSize, setPlannerHouseholdSize] = useState("2");
  const [plannerDays, setPlannerDays] = useState("7");
  const [plannerMealCategories, setPlannerMealCategories] = useState<MealCategory[]>(["Dinner"]);
  const [plannerPreferences, setPlannerPreferences] = useState("");
  const [chatRecipeBusyIndex, setChatRecipeBusyIndex] = useState<number | null>(null);
  const [chatCook, setChatCook] = useState<{ recipe: SavedRecipe; step: number } | null>(null);
  const [recognizedIngredients, setRecognizedIngredients] = useState<RecognizedIngredient[]>([]);
  const [recognitionBusy, setRecognitionBusy] = useState(false);
  const [recognitionError, setRecognitionError] = useState("");
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [unit, setUnit] = useState("pcs");
  const [location, setLocation] = useState("Fridge");
  const [useBy, setUseBy] = useState("");
  const [cost, setCost] = useState("");
  const [category, setCategory] = useState("Other");
  const [purchaseDate, setPurchaseDate] = useState("");
  const [shelfLife, setShelfLife] = useState("");
  const [itemNotes, setItemNotes] = useState("");
  const [shopName, setShopName] = useState("");
  const [expenseName, setExpenseName] = useState("");
  const [expenseAmount, setExpenseAmount] = useState("");
  const [budgetInput, setBudgetInput] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [recoverySession, setRecoverySession] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const receiptInputRef = useRef<HTMLInputElement>(null);
  const receiptFileRef = useRef<File | null>(null);
  const receiptOcrTextRef = useRef("");
  const receiptImageHashRef = useRef("");
  const receiptSaveLockRef = useRef(false);
  const barcodeImageInputRef = useRef<HTMLInputElement>(null);
  const ingredientImageInputRef = useRef<HTMLInputElement>(null);
  const cleanupCameraRef = useRef<(() => void) | null>(null);
  const remoteRevisionRef = useRef<number | null>(null);
  const lastPersistedRef = useRef("");
  const latestDataRef = useRef(data);
  const cloudDirtyRef = useRef(false);
  const cloudConflictRef = useRef(false);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingCloudSaveRef = useRef<Promise<void> | null>(null);
  const syncBlockedRef = useRef(false);
  const chatAbortRef = useRef<AbortController | null>(null);
  const recipeGenerationAbortRef = useRef<AbortController | null>(null);

  const chatStorageKey = `savora-ai-chat:${userId || "device"}`;
  const aiConsentKey = `savora-ai-consent:${userId || "device"}`;
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const saved = localStorage.getItem(chatStorageKey);
        const parsed: unknown = saved ? JSON.parse(saved) : [];
        setChatMessages(Array.isArray(parsed)
          ? parsed.slice(-30).filter((message): message is ChatMessage => Boolean(message) && typeof message === "object"
            && ((message as ChatMessage).role === "user" || (message as ChatMessage).role === "assistant")
            && typeof (message as ChatMessage).text === "string")
          : []);
        setAiDataConsent(localStorage.getItem(aiConsentKey) === AI_CONSENT_VERSION);
      } catch (error) {
        console.error("Could not load local Savora AI conversation", error);
        setChatMessages([]);
        setAiDataConsent(false);
      }
      setChatReadyFor(chatStorageKey);
      setChatError("");
    });
    return () => window.cancelAnimationFrame(frame);
  }, [aiConsentKey, chatStorageKey]);

  useEffect(() => {
    if (chatReadyFor !== chatStorageKey) return;
    try {
      localStorage.setItem(chatStorageKey, JSON.stringify(chatMessages.slice(-30)));
    } catch (error) {
      console.error("Could not save local Savora AI conversation", error);
      const frame = window.requestAnimationFrame(() => setChatError("Conversation history could not be saved in this browser."));
      return () => window.cancelAnimationFrame(frame);
    }
  }, [chatMessages, chatReadyFor, chatStorageKey]);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 3000);
  }, []);
  const sendChat = async (text = chatInput, retry = false) => {
    const prompt = text.trim();
    if (!prompt || chatBusy) return;
    if (!authenticated || !supabase) {
      setChatError("Sign in with a cloud account to use personalized Savora AI.");
      return;
    }
    if (!aiDataConsent) {
      setChatError("Review and accept the AI data-use notice before sending kitchen data.");
      return;
    }
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (sessionError || !token) {
      setChatError("Your session has expired. Sign in again to use Savora AI.");
      return;
    }
    const history: ChatMessage[] = retry ? chatMessages.slice(0, -1) : [...chatMessages, { role: "user", text: prompt }];
    const conversation = history.slice(-11).map(message => ({ ...message, text: message.text.slice(0, 2000) }));
    setChatMessages([...history, { role: "assistant" as const, text: "" }].slice(-30));
    setChatInput("");
    setChatError("");
    setChatBusy(true);
    const controller = new AbortController();
    chatAbortRef.current = controller;
    try {
      const response = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ messages: conversation, aiDataConsent: true }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const result = await response.json() as { error?: string };
        throw new Error(result.error || `Savora AI request failed (HTTP ${response.status}).`);
      }
      if (!response.body) throw new Error("Savora AI returned no response stream.");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let assistantText = "";
      const handleEvent = (event: string) => {
        const line = event.split("\n").find(value => value.startsWith("data: "));
        if (!line) return;
        const payload = line.slice(6);
        if (payload === "[DONE]") return;
        const result = JSON.parse(payload) as { text?: string; error?: string };
        if (result.error) throw new Error(result.error);
        if (result.text) {
          assistantText += result.text;
          setChatMessages(current => current.map((message, index) => index === current.length - 1 ? { ...message, text: assistantText } : message));
        }
      };
      while (true) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";
        events.forEach(handleEvent);
        if (done) break;
      }
      if (buffer.trim()) handleEvent(buffer);
      if (!assistantText.trim()) throw new Error("Savora AI returned an empty answer. Please retry.");
    } catch (error) {
      if (controller.signal.aborted) return;
      const message = error instanceof Error ? error.message : "Savora AI could not answer. Please try again.";
      setChatError(message);
      setChatMessages(current => current.map((item, index) => index === current.length - 1 && item.role === "assistant" && !item.text ? { ...item, text: `I couldn't complete that response: ${message}` } : item));
    } finally {
      if (chatAbortRef.current === controller) chatAbortRef.current = null;
      setChatBusy(false);
    }
  };
  const stopChat = () => {
    chatAbortRef.current?.abort();
    chatAbortRef.current = null;
    setChatBusy(false);
  };
  const generateAiRecipe = async () => {
    const prompt = ingredientName.trim();
    if (!prompt || recipeGenerating) return;
    if (!authenticated || !supabase) {
      setRecipeGenerationError("Sign in with a cloud account to generate a personalized recipe.");
      return;
    }
    if (!aiDataConsent) {
      setChatOpen(true);
      setRecipeGenerationError("Review and accept the AI data-use notice before generating a recipe.");
      return;
    }
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (sessionError || !token) {
      setRecipeGenerationError("Your session has expired. Sign in again to generate a recipe.");
      return;
    }
    setRecipeGenerating(true);
    setRecipeGenerationError("");
    const controller = new AbortController();
    recipeGenerationAbortRef.current = controller;
    try {
      const response = await fetch("/api/ai/recipes", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ prompt, aiDataConsent: true }),
        signal: controller.signal,
      });
      const result = await response.json() as { recipe?: GeneratedRecipe; error?: string };
      if (!response.ok) throw new Error(result.error || `Recipe generation failed (HTTP ${response.status}).`);
      if (!result.recipe) throw new Error("Savora AI returned an invalid recipe.");
      setGeneratedRecipe(result.recipe);
    } catch (error) {
      if (controller.signal.aborted) return;
      setRecipeGenerationError(error instanceof Error ? error.message : "Recipe generation failed. Please try again.");
    } finally {
      if (recipeGenerationAbortRef.current === controller) {
        recipeGenerationAbortRef.current = null;
        setRecipeGenerating(false);
      }
    }
  };
  const searchGroundedRecipes = async () => {
    const query = ingredientName.trim();
    if (!query || groundedSearchBusy) return;
    if (!authenticated || !supabase) {
      setGroundedSearchError("Sign in to search web recipes with your kitchen preferences.");
      return;
    }
    if (!aiDataConsent) {
      setChatOpen(true);
      setGroundedSearchError("Review and accept the AI data-use notice before searching.");
      return;
    }
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (sessionError || !token) {
      setGroundedSearchError("Your session has expired. Sign in again.");
      return;
    }
    setGroundedSearchBusy(true);
    setGroundedSearchError("");
    setGroundedSearchDone(true);
    setGroundedRecipes([]);
    try {
      const response = await fetch("/api/recipes/grounded", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ query, aiDataConsent: true }),
      });
      const result = await response.json() as { recipes?: OnlineRecipe[]; error?: string };
      if (!response.ok) throw new Error(result.error || `Grounded search failed (HTTP ${response.status}).`);
      setGroundedRecipes(Array.isArray(result.recipes) ? result.recipes : []);
      if (!result.recipes?.length) setGroundedSearchError("Google Search did not return a recipe with a verified source citation and usable cooking details.");
    } catch (error) {
      setGroundedSearchError(error instanceof Error ? error.message : "Grounded web recipe search failed.");
    } finally {
      setGroundedSearchBusy(false);
    }
  };
  const createWeeklyPlan = async () => {
    if (weeklyPlanBusy) return;
    if (!authenticated || !supabase) {
      setWeeklyPlanError("Sign in to create a meal plan using your kitchen data.");
      return;
    }
    if (!aiDataConsent) {
      setChatOpen(true);
      setChatError("Review and accept the AI data-use notice before generating a plan.");
      return;
    }
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (sessionError || !token) {
      setWeeklyPlanError("Your session has expired. Sign in again.");
      return;
    }
    setWeeklyPlanBusy(true);
    setWeeklyPlanError("");
    try {
      const response = await fetch("/api/ai/meal-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          aiDataConsent: true,
          servings: Number(plannerHouseholdSize),
          days: Number(plannerDays),
          startDate: plannerWeekStart,
          mealCategories: plannerMealCategories,
          preferences: plannerPreferences.trim(),
          allergies: plannerAllergiesDraft.trim(),
        }),
      });
      const result = await response.json() as unknown;
      const errorMessage = result && typeof result === "object" && typeof (result as { error?: unknown }).error === "string"
        ? (result as { error: string }).error
        : `Meal planning failed (HTTP ${response.status}).`;
      if (!response.ok) throw new Error(errorMessage);
      if (!isWeeklyPlan(result)) throw new Error("Savora AI returned a meal plan with missing titles, ingredients or instructions.");
      setWeeklyPlan(result);
    } catch (error) {
      setWeeklyPlanError(error instanceof Error ? error.message : "Savora AI could not create a weekly plan.");
    } finally {
      setWeeklyPlanBusy(false);
    }
  };
  const saveWeeklyPlan = () => {
    if (!weeklyPlan) return;
    const additions = weeklyPlan.days.flatMap(day => day.meals.map(meal => ({
      id: `planned:${crypto.randomUUID()}`,
      date: day.date,
      category: meal.category,
      recipe: plannedSavedRecipe(day.day, meal),
    })));
    const existing = new Set(data.plannedMeals.map(meal => `${meal.date}:${meal.category}`));
    const available = additions.filter(meal => !existing.has(`${meal.date}:${meal.category}`));
    const conflicts = additions.length - available.length;
    const notice = conflicts
      ? `${conflicts} meal slot${conflicts === 1 ? "" : "s"} already contain planned meals. Add generated meals only to empty slots? Existing meals will not be changed.`
      : `Add ${additions.length} AI-generated meals to your calendar? This will not change inventory or shopping records.`;
    if (!available.length || !window.confirm(notice)) return;
    setData(current => ({ ...current, plannedMeals: [...current.plannedMeals, ...available] }));
    setWeeklyPlan(null);
    notify(`${available.length} meal${available.length === 1 ? "" : "s"} added to your plan.`);
  };
  const resetPlannerForm = () => {
    setPlannerEditingId(null);
    setPlannerPreviewTarget(null);
    setPlannerRecipeSource("");
    setPlannerTitle("");
    setPlannerIngredients("");
    setPlannerInstructions("");
    setPlannerServings(String(data.householdSize || 2));
    setPlannerCookingMinutes("30");
  };
  const populatePlannerRecipe = (sourceId: string) => {
    setPlannerRecipeSource(sourceId);
    if (!sourceId) {
      setPlannerTitle("");
      setPlannerIngredients("");
      setPlannerInstructions("");
      setPlannerCookingMinutes("30");
      return;
    }
    const [source, id] = sourceId.split("|", 2);
    let recipe: SavedRecipe | undefined;
    if (source === "saved") recipe = data.savedRecipes.find(item => item.id === id);
    if (source === "online") {
      const online = onlineRecipes.find(item => `${item.provider}:${item.id}` === id);
      if (online) recipe = onlineSavedRecipe(online);
    }
    if (!recipe) return;
    setPlannerTitle(recipe.title);
    setPlannerIngredients(recipe.ingredients.map(item => item.amount ? `${item.amount} | ${item.name}` : item.name).join("\n"));
    setPlannerInstructions(recipe.instructions.join("\n"));
    setPlannerServings(String(recipe.servings ?? data.householdSize ?? 2));
    setPlannerCookingMinutes(String(recipe.cookingMinutes ?? 30));
  };
  const editPlannedMeal = (meal: PlannedMeal) => {
    setPlannerPreviewTarget(null);
    setPlannerEditingId(meal.id);
    setPlannerDate(meal.date);
    setPlannerCategory(meal.category);
    setPlannerTitle(meal.recipe.title);
    setPlannerIngredients(meal.recipe.ingredients.map(item => item.amount ? `${item.amount} | ${item.name}` : item.name).join("\n"));
    setPlannerInstructions(meal.recipe.instructions.join("\n"));
    setPlannerServings(String(meal.recipe.servings ?? data.householdSize ?? 2));
    setPlannerCookingMinutes(String(meal.recipe.cookingMinutes ?? 30));
    setPlannerRecipeSource("");
    setPlannerFormOpen(true);
  };
  const editWeeklyPlanMeal = (day: WeeklyPlan["days"][number], meal: WeeklyPlanMeal) => {
    setPlannerEditingId(null);
    setPlannerPreviewTarget({ date: day.date, category: meal.category });
    setPlannerDate(day.date);
    setPlannerCategory(meal.category);
    setPlannerTitle(meal.title);
    setPlannerIngredients(meal.ingredients.map(item => item.amount ? `${item.amount} | ${item.name}` : item.name).join("\n"));
    setPlannerInstructions(meal.instructions.join("\n"));
    setPlannerServings(String(meal.servings));
    setPlannerCookingMinutes(String(meal.cookingMinutes));
    setPlannerRecipeSource("");
    setPlannerFormOpen(true);
  };
  const savePlannedMeal = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const title = plannerTitle.trim();
    const ingredients = plannerIngredients.split(/\r?\n/).map(line => {
      const [amount, ...nameParts] = line.split("|");
      const name = nameParts.length ? nameParts.join("|").trim() : line.trim();
      return name ? { name, amount: nameParts.length ? amount.trim() : "" } : null;
    }).filter((item): item is { name: string; amount: string } => Boolean(item));
    const instructions = plannerInstructions.split(/\r?\n/).map(step => step.trim()).filter(Boolean);
    const servings = Number(plannerServings);
    const cookingMinutes = Number(plannerCookingMinutes);
    if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(plannerDate) || !ingredients.length || !instructions.length
      || !Number.isInteger(servings) || servings < 1 || servings > 30
      || !Number.isInteger(cookingMinutes) || cookingMinutes < 1 || cookingMinutes > 1440) {
      notify("Add a title, ingredients, instructions, a valid date, and reasonable cooking and serving amounts.");
      return;
    }
    if (plannerPreviewTarget && weeklyPlan) {
      if (!weeklyPlan.days.some(day => day.date === plannerDate)) {
        notify("Move this suggestion to a date within the generated preview.");
        return;
      }
      const targetDay = weeklyPlan.days.find(day => day.date === plannerDate);
      const collides = targetDay?.meals.some(meal => meal.category === plannerCategory
        && !(plannerDate === plannerPreviewTarget.date && meal.category === plannerPreviewTarget.category));
      if (collides) {
        notify("That preview date already has a meal in this category.");
        return;
      }
      const edited: WeeklyPlanMeal = { category: plannerCategory, title, ingredients, instructions, servings, cookingMinutes };
      setWeeklyPlan(current => current ? {
        ...current,
        days: current.days.map(day => {
          const remaining = day.meals.filter(meal => !(day.date === plannerPreviewTarget.date && meal.category === plannerPreviewTarget.category));
          return day.date === plannerDate ? { ...day, meals: [...remaining, edited] } : { ...day, meals: remaining };
        }),
      } : null);
      setPlannerFormOpen(false);
      resetPlannerForm();
      notify("AI meal preview updated. It has not been saved to your calendar.");
      return;
    }
    const recipe: SavedRecipe = {
      id: `personal-plan:${plannerEditingId ?? crypto.randomUUID()}`,
      title,
      kind: "savora",
      provider: "Personal meal",
      sourceUrl: null,
      attributionUrl: null,
      image: null,
      description: "",
      cookingMinutes,
      servings,
      ingredients,
      instructions,
      savedAt: new Date().toISOString(),
    };
    const planned: PlannedMeal = { id: plannerEditingId ?? `planned:${crypto.randomUUID()}`, date: plannerDate, category: plannerCategory, recipe };
    setData(current => ({
      ...current,
      plannedMeals: plannerEditingId
        ? current.plannedMeals.map(item => item.id === plannerEditingId ? planned : item)
        : [...current.plannedMeals, planned],
    }));
    setPlannerWeekStart(localDateKey(startOfWeek(new Date(`${plannerDate}T00:00:00`))));
    setPlannerFormOpen(false);
    resetPlannerForm();
    notify(plannerEditingId ? "Planned meal updated." : "Meal added to your plan.");
  };
  const removePlannedMeal = (meal: PlannedMeal) => {
    if (!window.confirm(`Remove “${meal.recipe.title}” from your meal plan?`)) return;
    setData(current => ({ ...current, plannedMeals: current.plannedMeals.filter(item => item.id !== meal.id) }));
  };
  const repeatPlannedMeal = (meal: PlannedMeal) => {
    const nextDate = localDateKey(addDays(new Date(`${meal.date}T00:00:00`), 7));
    if (!window.confirm(`Repeat “${meal.recipe.title}” on ${nextDate}?`)) return;
    setData(current => ({ ...current, plannedMeals: [...current.plannedMeals, { ...meal, id: `planned:${crypto.randomUUID()}`, date: nextDate }] }));
    notify("Meal repeated for the following week.");
  };
  const addPlannerMealsToShopping = () => {
    const start = plannerWeekStart;
    const end = localDateKey(addDays(new Date(`${start}T00:00:00`), 6));
    const meals = data.plannedMeals.filter(meal => meal.date >= start && meal.date <= end);
    if (!meals.length) {
      notify("There are no planned meals this week yet.");
      return;
    }
    const stocked = new Set(data.inventory.filter(item => item.quantity !== null && item.quantity > 0).map(item => ingredientKey(item.name)));
    const alreadyListed = new Set(data.shopping.filter(item => !item.checked).map(item => ingredientKey(item.name)));
    const missing = new Map<string, { name: string; amount: string }>();
    meals.flatMap(meal => meal.recipe.ingredients).forEach(item => {
      const key = ingredientKey(item.name);
      if (key && !stocked.has(key) && !alreadyListed.has(key) && !missing.has(key)) missing.set(key, item);
    });
    const additions = [...missing.values()].map(item => ({
      id: crypto.randomUUID(), name: item.name, quantity: 1, unit: "item",
      displayQuantity: item.amount || "Amount not provided", checked: false,
    }));
    if (!additions.length) {
      notify("No new ingredient names are missing from your kitchen and shopping list.");
      return;
    }
    if (!window.confirm(`Add ${additions.length} ingredient${additions.length === 1 ? "" : "s"} not currently listed in your inventory to shopping? Amounts are recipe amounts where provided; inventory quantity conversion is not inferred.`)) return;
    setData(current => ({ ...current, shopping: [...current.shopping, ...additions] }));
    notify(`${additions.length} missing ingredients added to shopping.`);
  };
  const createChatRecipeCard = async (assistantIndex: number) => {
    const answer = chatMessages[assistantIndex];
    if (!answer || answer.role !== "assistant" || chatRecipeBusyIndex !== null) return;
    if (!authenticated || !supabase || !aiDataConsent) {
      setChatError("Sign in and accept the AI data-use notice to create a recipe card.");
      return;
    }
    const previousQuestion = chatMessages.slice(0, assistantIndex).reverse().find(message => message.role === "user")?.text ?? "";
    const prompt = `Create a cookable recipe card based on this food request: ${previousQuestion}. Use this answer as context, but correct missing quantities and steps where necessary: ${answer.text}`.slice(0, 500);
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (sessionError || !token) {
      setChatError("Your session has expired. Sign in again.");
      return;
    }
    setChatRecipeBusyIndex(assistantIndex);
    setChatError("");
    try {
      const response = await fetch("/api/ai/recipes", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ prompt, aiDataConsent: true }),
      });
      const result = await response.json() as { recipe?: GeneratedRecipe; error?: string };
      if (!response.ok || !result.recipe) throw new Error(result.error || `Recipe card generation failed (HTTP ${response.status}).`);
      const recipeCard = generatedSavedRecipe(result.recipe);
      setChatMessages(current => current.map((message, index) => index === assistantIndex ? { ...message, recipeCard } : message));
    } catch (error) {
      setChatError(error instanceof Error ? error.message : "Could not create a recipe card.");
    } finally {
      setChatRecipeBusyIndex(null);
    }
  };
  const recognizeIngredientPhoto = async (file?: File) => {
    if (!file) return;
    if (!authenticated || !supabase) {
      setRecognitionError("Sign in to use Gemini ingredient recognition.");
      return;
    }
    if (!aiDataConsent) {
      setChatOpen(true);
      setRecognitionError("Review and accept the AI data-use notice before sending this image.");
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setRecognitionError("Choose an image smaller than 6 MB.");
      return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setRecognitionError("Use a JPEG, PNG or WebP image.");
      return;
    }
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (sessionError || !token) {
      setRecognitionError("Your session has expired. Sign in again.");
      return;
    }
    setRecognitionBusy(true);
    setRecognitionError("");
    setRecognizedIngredients([]);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = "";
      for (let offset = 0; offset < bytes.length; offset += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
      }
      const response = await fetch("/api/ai/recognize-ingredients", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ image: btoa(binary), mimeType: file.type, aiDataConsent: true }),
      });
      const result = await response.json() as { items?: Omit<RecognizedIngredient, "include">[]; error?: string };
      if (!response.ok) throw new Error(result.error || `Image recognition failed (HTTP ${response.status}).`);
      setRecognizedIngredients((result.items ?? []).map(item => ({ ...item, include: true })));
      if (!result.items?.length) setRecognitionError("No ingredients could be identified confidently. Review the photo or add items manually.");
    } catch (error) {
      setRecognitionError(error instanceof Error ? error.message : "Gemini could not identify this image.");
    } finally {
      setRecognitionBusy(false);
    }
  };
  const saveRecognizedIngredients = () => {
    const selected = recognizedIngredients.filter(item => item.include && item.name.trim());
    if (!selected.length) return;
    const parsedAmounts = selected.map(item => {
      const match = /^(\d+(?:\.\d+)?)\s*(g|kg|ml|l|pcs?|pieces?|pack|packs|slices?)?$/i.exec(item.amount.trim());
      const rawUnit = match?.[2]?.toLowerCase();
      const unit = rawUnit && ["pc", "pcs", "piece", "pieces"].includes(rawUnit) ? "pcs"
        : rawUnit && ["pack", "packs"].includes(rawUnit) ? "pack"
        : rawUnit === "slice" || rawUnit === "slices" ? "slices"
        : rawUnit ?? "pcs";
      return match && Number(match[1]) > 0
        ? { quantity: Number(match[1]), unit }
        : null;
    });
    if (parsedAmounts.some(amount => !amount)) {
      setRecognitionError("Enter a positive amount using pcs, g, kg, ml, l, pack or slices for each selected ingredient.");
      return;
    }
    if (!window.confirm(`Add ${selected.length} reviewed ingredient${selected.length === 1 ? "" : "s"} to your kitchen? Names and amounts are AI suggestions; verify them first.`)) return;
    selected.forEach((item, index) => {
      const amount = parsedAmounts[index];
      if (!amount) return;
      addInventory({
        name: item.name,
        quantity: amount.quantity,
        unit: amount.unit,
        location: "Pantry",
        notes: `Gemini photo suggestion (${item.confidence} confidence); user reviewed`,
      });
    });
    setRecognizedIngredients([]);
    setRecognitionError("");
    notify(`${selected.length} reviewed item${selected.length === 1 ? "" : "s"} added. Check quantities and storage.`);
  };
  const saveRecipeToLibrary = (recipe: SavedRecipe) => {
    if (!window.confirm(`Save “${recipe.title}” to My Recipes?`)) return;
    setData(current => ({
      ...current,
      favorites: current.favorites.includes(recipe.id) ? current.favorites : [...current.favorites, recipe.id],
      savedRecipes: [recipe, ...current.savedRecipes.filter(item => item.id !== recipe.id)].slice(0, 100),
    }));
    notify("Recipe saved to My Recipes.");
  };
  const removeSavedRecipe = (recipe: SavedRecipe) => {
    if (!window.confirm(`Remove “${recipe.title}” from My Recipes?`)) return;
    setData(current => ({
      ...current,
      favorites: current.favorites.filter(item => item !== recipe.id),
      savedRecipes: current.savedRecipes.filter(item => item.id !== recipe.id),
    }));
  };
  const addAiRecipeIngredients = (ingredients: { name: string; amount: string }[]) => {
    const stocked = new Set(data.inventory.filter(item => item.quantity !== null && item.quantity > 0).map(item => ingredientKey(item.name)));
    const selected = ingredients.filter(item => item.name.trim() && !stocked.has(ingredientKey(item.name)));
    if (!selected.length) return;
    if (!window.confirm(`Add ${selected.length} AI-suggested ingredient${selected.length === 1 ? "" : "s"} to your shopping list?`)) return;
    const existing = new Set(data.shopping.filter(item => !item.checked).map(item => ingredientKey(item.name)));
    const additions = selected.filter(item => {
      const key = ingredientKey(item.name);
      if (existing.has(key)) return false;
      existing.add(key);
      return true;
    }).map(item => ({
      id: crypto.randomUUID(), name: item.name, quantity: 1, unit: "item",
      displayQuantity: item.amount || "Amount not provided", checked: false,
    }));
    if (!additions.length) {
      notify("These ingredients are already on your shopping list.");
      return;
    }
    setData(current => ({ ...current, shopping: [...current.shopping, ...additions] }));
    notify(`${additions.length} confirmed ingredients added to shopping.`);
  };
  const resetOnlineSearch = () => {
    recipeGenerationAbortRef.current?.abort();
    recipeGenerationAbortRef.current = null;
    setRecipeGenerating(false);
    setOnlinePage(0);
    setOnlineRecipes([]);
    setOnlineHasMore(false);
    setOnlineLoadingMore(false);
    setOnlineSearchStatus("idle");
    setOnlineSearchError("");
    setOnlineProviderWarning("");
    setOnlineMoreError("");
    setGeneratedRecipe(null);
    setRecipeGenerationError("");
    setGroundedRecipes([]);
    setGroundedSearchError("");
    setGroundedSearchDone(false);
    setGroundedSearchBusy(false);
    setRecipeGenerating(false);
  };
  const setData = useCallback<Dispatch<SetStateAction<AppData>>>((next) => {
    if (receiptSaveLockRef.current) {
      notify("Receipt import is saving. Wait for it to finish before changing your kitchen data.");
      return;
    }
    if (authenticated && (!navigator.onLine || syncBlockedRef.current)) {
      notify(navigator.onLine ? "Unable to sync right now. Retry before changing your cloud data." : "Offline: changes are paused until you reconnect.");
      return;
    }
    if (authenticated) cloudDirtyRef.current = true;
    if (authenticated) setHasUnsyncedChanges(true);
    setDataInternal(next);
  }, [authenticated, notify]);
  const savePreferenceDraft = (preferences: UserPreferences) => {
    setData(current => {
      if (JSON.stringify(current.preferences) === JSON.stringify(preferences)) return current;
      return { ...current, preferences };
    });
  };
  const toggleAppearance = () => {
    const nextDark = !dark;
    setDark(nextDark);
    setData(current => ({
      ...current,
      preferences: { ...current.preferences, appearance: nextDark ? "dark" : "light", updatedAt: new Date().toISOString() },
    }));
  };

  const lookupBarcode = useCallback(async (value: string) => {
    const digits = value.replace(/\D/g, "");
    if (digits.length < 8 || digits.length > 14) {
      notify("Enter a valid product barcode (8–14 digits).");
      return;
    }
    setScanBusy(true);
    setProduct(null);
    try {
      const response = await fetch(`https://world.openfoodfacts.org/api/v2/product/${digits}.json?fields=product_name,brands`);
      if (!response.ok) throw new Error(`Product lookup returned ${response.status}`);
      const result = await response.json();
      if (result.status !== 1 || !result.product?.product_name) {
        notify("Product not found in Open Food Facts. Add it manually instead.");
      } else {
        setProduct({ name: result.product.product_name, brand: result.product.brands, source: "Open Food Facts" });
      }
    } catch (error) {
      notify(error instanceof Error ? `Product lookup failed: ${error.message}` : "Product lookup failed. You can still add it manually.");
    } finally {
      setScanBusy(false);
    }
  }, [notify]);

  const decodeBarcodeImage = async (file?: File) => {
    if (!file) return;
    setScanBusy(true);
    const imageUrl = URL.createObjectURL(file);
    try {
      const reader = new BrowserMultiFormatReader();
      const result = await reader.decodeFromImageUrl(imageUrl);
      setBarcode(result.getText());
      await lookupBarcode(result.getText());
    } catch (error) {
      notify(error instanceof Error ? "No barcode was found in that image. Try a clearer image or enter the digits manually." : "Could not read the barcode image.");
    } finally {
      URL.revokeObjectURL(imageUrl);
      setScanBusy(false);
    }
  };

  const navigateTo = useCallback((next: View) => {
    if (next !== "Scan") {
      setCameraOn(false);
      cleanupCameraRef.current?.();
    }
    setView(next);
    const url = new URL(window.location.href);
    url.searchParams.set("view", next.toLowerCase());
    window.history.pushState({ view: next }, "", url);
  }, []);
  const openScan = useCallback(() => {
    setCameraOn(false);
    cleanupCameraRef.current?.();
    navigateTo("Scan");
    setScanSheetOpen(true);
  }, [navigateTo]);
  const retryCloudLoad = () => {
    if (cloudDirtyRef.current && !window.confirm("Reloading cloud data will discard edits that have not synced. Continue?")) return;
    cloudDirtyRef.current = false;
    cloudConflictRef.current = false;
    setSyncConflict(false);
    setHasUnsyncedChanges(false);
    syncBlockedRef.current = false;
    setRetrySync(value => value + 1);
  };

  useEffect(() => {
    if (!preferencesReady || view !== "Recipes" || recipeMode !== "Explore" || recipeFilterOptionsLoaded) return;
    const controller = new AbortController();
    void fetch("/api/recipes/options", { signal: controller.signal })
      .then(async response => {
        const result = await response.json() as { cuisines?: string[]; categories?: string[]; error?: string };
        if (!response.ok) throw new Error(result.error || "Recipe filters could not be loaded.");
        setRecipeFilterOptions({
          cuisines: Array.isArray(result.cuisines) ? result.cuisines : [],
          categories: Array.isArray(result.categories) ? result.categories : [],
        });
        setRecipeFilterOptionsError("");
      })
      .catch(error => {
        if (controller.signal.aborted) return;
        setRecipeFilterOptionsError(error instanceof Error ? error.message : "Recipe filters could not be loaded.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setRecipeFilterOptionsLoaded(true);
      });
    return () => controller.abort();
  }, [data.preferences.cuisines, preferencesReady, recipeCuisine, recipeMode, recipeFilterOptionsLoaded, view]);

  useEffect(() => {
    latestDataRef.current = data;
  }, [data]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setDark(localStorage.getItem("savora-theme") === "dark");
      setLocalSession(localStorage.getItem("savora-local-session") === "yes");
      try {
        const searches: unknown = JSON.parse(localStorage.getItem("savora-recent-recipe-searches") ?? "[]");
        if (Array.isArray(searches)) setRecentRecipeSearches(searches.filter((item): item is string => typeof item === "string").slice(0, 6));
      } catch {
        localStorage.removeItem("savora-recent-recipe-searches");
      }
      setPreferencesReady(true);
      if (!cloudAuthConfigured) setAuthReady(true);
      const initialView = new URLSearchParams(window.location.search).get("view")?.toLowerCase();
      const validViews: View[] = ["Today", "Kitchen", "Scan", "Recipes", "Shop", "Budget", "Planner", "Profile", "Account", "Settings", "Help", "About", "Privacy", "Legal", "Preferences"];
      const viewFromUrl = validViews.find(item => item.toLowerCase() === initialView);
      if (viewFromUrl) setView(viewFromUrl);
    });
    const validViews: View[] = ["Today", "Kitchen", "Scan", "Recipes", "Shop", "Budget", "Planner", "Profile", "Account", "Settings", "Help", "About", "Privacy", "Legal", "Preferences"];
    const onPopState = () => {
      const current = new URLSearchParams(window.location.search).get("view")?.toLowerCase();
      const next = validViews.find(item => item.toLowerCase() === current) ?? "Today";
      setView(next);
      setScanSheetOpen(false);
      if (next !== "Scan") {
        setCameraOn(false);
        cleanupCameraRef.current?.();
      }
    };
    window.addEventListener("popstate", onPopState);
    if (cloudAuthConfigured) {
      const client = createClient(supabaseUrl!, supabaseAnonKey!);
      window.requestAnimationFrame(() => setSupabase(client));
      void client.auth.getSession().then(({ data: sessionData, error }) => {
        if (error) {
          console.error("Savora session restoration failed", error);
          setCloudStatus("error");
          setAuthReady(true);
          return;
        }
        if (sessionData.session) {
          setAuthenticated(true);
          setUserEmail(sessionData.session.user.email ?? "");
          setUserId(sessionData.session.user.id);
          setUserName(String(sessionData.session.user.user_metadata.display_name ?? ""));
          setUserCreatedAt(sessionData.session.user.created_at ?? "");
          setEmailVerified(Boolean(sessionData.session.user.email_confirmed_at));
          void client.from("profiles").select("display_name").eq("id", sessionData.session.user.id).maybeSingle()
            .then(({ data: profile, error: profileError }) => {
              if (profileError) console.error("Savora profile lookup failed", profileError);
              if (profile?.display_name) setUserName(profile.display_name);
            });
        }
        setAuthReady(true);
      });
      const { data: subscription } = client.auth.onAuthStateChange((event, session) => {
        setAuthenticated(Boolean(session));
        setAuthReady(true);
        setUserEmail(session?.user.email ?? "");
        setUserId(session?.user.id ?? "");
        setUserName(String(session?.user.user_metadata.display_name ?? ""));
        setUserCreatedAt(session?.user.created_at ?? "");
        setEmailVerified(Boolean(session?.user.email_confirmed_at));
        if (event === "PASSWORD_RECOVERY") {
          setRecoverySession(true);
          setAuthMode("reset");
        }
      });
      return () => {
        window.cancelAnimationFrame(frame);
        window.removeEventListener("popstate", onPopState);
        subscription.subscription.unsubscribe();
      };
    }
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("popstate", onPopState);
    };
  }, []);

  useEffect(() => {
    if (!preferencesReady || view !== "Recipes" || recipeMode !== "Explore") return;
    const query = ingredientName.trim();
    if (query.length < 2 && !recipeCuisine && !recipeCategory) {
      const timer = window.setTimeout(() => {
        setOnlineRecipes([]);
        setOnlineHasMore(false);
        setOnlineSearchStatus("idle");
        setOnlineSearchError("");
      }, 0);
      return () => window.clearTimeout(timer);
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      if (onlinePage === 0) {
        setOnlineSearchStatus("loading");
        setOnlineSearchError("");
      } else {
        setOnlineLoadingMore(true);
        setOnlineMoreError("");
      }
      const params = new URLSearchParams({ q: query, mode: recipeSearchMode, page: String(onlinePage) });
      if (recipeCuisine) params.set("cuisine", recipeCuisine);
      if (recipeCategory) params.set("category", recipeCategory);
      try {
        const response = await fetch(`/api/recipes/search?${params}`, { signal: controller.signal });
        const result = await response.json() as { recipes?: OnlineRecipe[]; hasMore?: boolean; error?: string; providerWarning?: string | null };
        if (!response.ok) throw new Error(result.error || `Recipe search failed (HTTP ${response.status}).`);
        const results = Array.isArray(result.recipes) ? result.recipes : [];
        setOnlineRecipes(current => onlinePage === 0 ? results : [...current, ...results]);
        setOnlineHasMore(Boolean(result.hasMore));
        setOnlineProviderWarning(result.providerWarning ?? "");
        setOnlineSearchStatus("success");
        if (query.length >= 2) {
          setRecentRecipeSearches(current => {
            const searches = [query, ...current.filter(item => normalized(item) !== normalized(query))].slice(0, 6);
            localStorage.setItem("savora-recent-recipe-searches", JSON.stringify(searches));
            return searches;
          });
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        const message = error instanceof Error ? error.message : "Recipe search failed. Try again.";
        if (onlinePage === 0) {
          setOnlineSearchStatus("error");
          setOnlineSearchError(message);
        } else {
          setOnlineMoreError(message);
        }
      } finally {
        if (!controller.signal.aborted && onlinePage > 0) setOnlineLoadingMore(false);
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [ingredientName, onlinePage, preferencesReady, recipeCategory, recipeCuisine, recipeMode, recipeRetry, recipeSearchMode, view]);

  const storageKey = authenticated ? `cloud:${userId}` : "local";
  useEffect(() => {
    if (!authenticated) {
      const localKey = "savora-data-local";
      cloudDirtyRef.current = false;
      cloudConflictRef.current = false;
      const frame = window.requestAnimationFrame(() => {
        const nextData = readData(localKey);
        setDataInternal(nextData);
        setDietaryPreferencesDraft(nextData.dietaryPreferences);
        setPlannerAllergiesDraft(nextData.allergies);
        setPlannerHouseholdSize(String(nextData.householdSize));
        setPlannerPreferences(nextData.dietaryPreferences);
        const today = new Date();
        setPlannerWeekStart(localDateKey(startOfWeek(today)));
        setPlannerDate(localDateKey(today));
        setSyncConflict(false);
        setHasUnsyncedChanges(false);
        lastPersistedRef.current = JSON.stringify(nextData);
        setLoadedFor(storageKey);
      });
      return () => window.cancelAnimationFrame(frame);
    }
    if (!supabase || !userId) return;
    let active = true;
    syncBlockedRef.current = false;
    const statusFrame = window.requestAnimationFrame(() => setCloudStatus("syncing"));
    const load = async () => {
      const { data: row, error } = await supabase.from("savora_user_data")
        .select("data, revision")
        .eq("user_id", userId)
        .maybeSingle();
      if (!active) return;
      if (error) {
        syncBlockedRef.current = true;
        setCloudStatus(navigator.onLine ? "error" : "offline");
        setLoadedFor(storageKey);
        setDataInternal(EMPTY);
        lastPersistedRef.current = JSON.stringify(EMPTY);
        return;
      }
      const nextData = row?.data ? normalizeData(row.data) : EMPTY;
      if (cloudDirtyRef.current && JSON.stringify(nextData) !== JSON.stringify(latestDataRef.current)) {
        syncBlockedRef.current = true;
        cloudConflictRef.current = true;
        setSyncConflict(true);
        setHasUnsyncedChanges(true);
        remoteRevisionRef.current = row?.revision ?? 0;
        setLoadedFor(storageKey);
        setCloudStatus("error");
        return;
      }
      syncBlockedRef.current = false;
      cloudConflictRef.current = false;
      setSyncConflict(false);
      setHasUnsyncedChanges(false);
      remoteRevisionRef.current = row?.revision ?? 0;
      setDataInternal(nextData);
      setDietaryPreferencesDraft(nextData.dietaryPreferences);
      setPlannerAllergiesDraft(nextData.allergies);
      setPlannerHouseholdSize(String(nextData.householdSize));
      setPlannerPreferences(nextData.dietaryPreferences);
      const today = new Date();
      setPlannerWeekStart(localDateKey(startOfWeek(today)));
      setPlannerDate(localDateKey(today));
      lastPersistedRef.current = JSON.stringify(nextData);
      setLoadedFor(storageKey);
      setCloudStatus(navigator.onLine ? "saved" : "offline");
    };
    void load();
    const channel = supabase.channel(`savora-data-${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "savora_user_data", filter: `user_id=eq.${userId}` }, payload => {
        const row = payload.new as { data?: unknown; revision?: number };
        if (!row.data || typeof row.revision !== "number") return;
        const nextData = normalizeData(row.data);
        const serialized = JSON.stringify(nextData);
        if (row.revision <= (remoteRevisionRef.current ?? 0)) return;
        if (cloudDirtyRef.current && serialized !== JSON.stringify(latestDataRef.current)) {
          syncBlockedRef.current = true;
          cloudConflictRef.current = true;
          setSyncConflict(true);
          setHasUnsyncedChanges(true);
          setCloudStatus("error");
          notify("Your cloud data changed elsewhere. Review the sync warning before retrying.");
          return;
        }
        if (serialized !== lastPersistedRef.current) {
          setDataInternal(nextData);
          lastPersistedRef.current = serialized;
        }
        remoteRevisionRef.current = row.revision;
        cloudDirtyRef.current = false;
        setHasUnsyncedChanges(false);
        setCloudStatus(navigator.onLine ? "saved" : "offline");
      })
      .subscribe(status => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          syncBlockedRef.current = true;
          setCloudStatus("error");
        }
      });
    return () => {
      active = false;
      window.cancelAnimationFrame(statusFrame);
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      void supabase.removeChannel(channel);
    };
  }, [authenticated, notify, retrySync, storageKey, supabase, userId]);

  useEffect(() => {
    if (authenticated) {
      if (!supabase || !userId || loadedFor !== storageKey) return;
      const serialized = JSON.stringify(data);
      if (serialized === lastPersistedRef.current || syncBlockedRef.current) return;
      if (!navigator.onLine) {
        return;
      }
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      syncTimerRef.current = setTimeout(() => {
        const previousSave = pendingCloudSaveRef.current;
        const savePromise = (async () => {
          await previousSave;
          if (!navigator.onLine || syncBlockedRef.current) return;
          setCloudStatus("syncing");
          const expectedRevision = remoteRevisionRef.current;
          const result = expectedRevision === 0
            ? await supabase.from("savora_user_data").insert({ user_id: userId, data, revision: 1 }).select("revision").maybeSingle()
            : await supabase.from("savora_user_data").update({ data, revision: (expectedRevision ?? 1) + 1 }).eq("user_id", userId).eq("revision", expectedRevision ?? 1).select("revision").maybeSingle();
          if (result.error || !result.data) {
            syncBlockedRef.current = true;
            setCloudStatus("error");
            return;
          }
          remoteRevisionRef.current = result.data.revision;
          lastPersistedRef.current = serialized;
          cloudDirtyRef.current = false;
          cloudConflictRef.current = false;
          setHasUnsyncedChanges(false);
          setSyncConflict(false);
          setCloudStatus("saved");
        })().catch(error => {
          syncBlockedRef.current = true;
          setCloudStatus("error");
          console.error("Could not save pending Savora cloud changes", error);
        });
        pendingCloudSaveRef.current = savePromise;
        void savePromise.then(() => {
          if (pendingCloudSaveRef.current === savePromise) pendingCloudSaveRef.current = null;
        });
      }, 500);
      return () => {
        if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      };
    }
    if (loadedFor === storageKey) {
      localStorage.setItem("savora-data-local", JSON.stringify(data));
      lastPersistedRef.current = JSON.stringify(data);
    }
  }, [authenticated, data, loadedFor, storageKey, supabase, userId]);

  useEffect(() => {
    const updateOffline = () => { if (!navigator.onLine) setCloudStatus("offline"); };
    const updateOnline = () => {
      syncBlockedRef.current = false;
      setRetrySync(value => value + 1);
      setCloudStatus("syncing");
    };
    window.addEventListener("online", updateOffline);
    window.addEventListener("offline", updateOffline);
    window.addEventListener("online", updateOnline);
    return () => {
      window.removeEventListener("online", updateOffline);
      window.removeEventListener("offline", updateOffline);
      window.removeEventListener("online", updateOnline);
    };
  }, []);

  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      void navigator.serviceWorker.register("/sw.js").catch(error => {
        console.error("Savora service worker registration failed", error);
      });
    }
  }, []);
  useEffect(() => {
    if (preferencesReady) localStorage.setItem("savora-theme", dark ? "dark" : "light");
  }, [dark, preferencesReady]);

  useEffect(() => {
    if (!preferencesReady || loadedFor !== storageKey) return;
    const appearance = data.preferences.appearance;
    if (appearance !== "system") {
      const frame = window.requestAnimationFrame(() => {
        setDark(appearance === "dark");
        setThemeReadyFor(storageKey);
      });
      return () => window.cancelAnimationFrame(frame);
    }
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const frame = window.requestAnimationFrame(() => {
      setDark(media.matches);
      setThemeReadyFor(storageKey);
    });
    const updateSystemTheme = () => setDark(media.matches);
    media.addEventListener("change", updateSystemTheme);
    return () => {
      window.cancelAnimationFrame(frame);
      media.removeEventListener("change", updateSystemTheme);
    };
  }, [data.preferences.appearance, loadedFor, preferencesReady, storageKey]);

  useEffect(() => {
    if (!pendingPreferenceDestination) return;
    if (authenticated && cloudStatus === "error") {
      const frame = window.requestAnimationFrame(() => {
        setPreferenceSaving(false);
        setPreferenceError("Preferences are not confirmed as saved. Retry cloud sync before leaving this screen.");
      });
      return () => window.cancelAnimationFrame(frame);
    }
    if (authenticated && (!hasUnsyncedChanges && cloudStatus === "saved")) {
      const frame = window.requestAnimationFrame(() => {
        setPendingPreferenceDestination(null);
        setPreferenceSaving(false);
        setPreferenceError("");
        navigateTo(pendingPreferenceDestination);
      });
      return () => window.cancelAnimationFrame(frame);
    }
    if (!authenticated) {
      const frame = window.requestAnimationFrame(() => {
        setPendingPreferenceDestination(null);
        setPreferenceSaving(false);
        setPreferenceError("");
        navigateTo(pendingPreferenceDestination);
      });
      return () => window.cancelAnimationFrame(frame);
    }
  }, [authenticated, cloudStatus, hasUnsyncedChanges, navigateTo, pendingPreferenceDestination]);

  useEffect(() => {
    if (!cameraOn || !videoRef.current) return;
    const reader = new BrowserMultiFormatReader();
    let active = true;
    void reader.decodeFromVideoDevice(undefined, videoRef.current, (result, _error, controls) => {
      if (controls) cleanupCameraRef.current = () => controls.stop();
      if (result && active) {
        setBarcode(result.getText());
        setCameraOn(false);
        cleanupCameraRef.current?.();
        void lookupBarcode(result.getText());
      }
    }).catch((error: unknown) => {
      if (active) {
        setCameraOn(false);
        notify(error instanceof Error ? `Camera unavailable: ${error.message}` : "Camera unavailable. Enter a barcode or upload a receipt instead.");
      }
    });
    return () => {
      active = false;
      cleanupCameraRef.current?.();
    };
  }, [cameraOn, lookupBarcode, notify]);

  const buildReceiptRow = (candidate: Partial<ReceiptRow> & { id: string; name: string; sourceLine: string }, purchaseDate: string): ReceiptRow => {
    const name = candidate.name.trim().replace(/^[A-Z0-9 &./-]+$/, value => value.toLowerCase().replace(/\b[a-z]/g, letter => letter.toUpperCase()));
    const category = categorizeReceiptItem(candidate.name, candidate.category);
    const classifiedProduct = candidate.referenceProductId ? getFoodKeeperProductById(candidate.referenceProductId) : null;
    const localReference = findFoodKeeperMatch(candidate.name, category);
    const classifiedReference = isFoodKeeperReferenceCompatible(candidate.name, classifiedProduct) && localReference?.ID === classifiedProduct.ID ? classifiedProduct : null;
    const productReference = classifiedReference ?? localReference;
    const preferred = data.preferences.storageHabits.find(item => /fridge|freezer|pantry|room temperature/i.test(item));
    const location = candidate.location ?? suggestStorage(productReference, category, preferred);
    const suggestion = createReminderSuggestion({
      purchaseDate,
      actualPackageDate: candidate.actualPackageDate ?? "",
      product: productReference,
      location,
      category,
      packaged: Boolean(candidate.packageSize || candidate.brand)
        || ["Dairy", "Grains", "Bakery", "Frozen", "Pantry"].includes(category),
    });
    return {
      id: candidate.id,
      sourceLine: candidate.sourceLine,
      name,
      brand: candidate.brand ?? "",
      variant: candidate.variant ?? "",
      quantity: candidate.quantity ?? null,
      unit: candidate.unit ?? "item",
      packageSize: candidate.packageSize ?? "",
      barcode: candidate.barcode ?? "",
      catalogMatch: candidate.catalogMatch ?? "",
      price: candidate.price ?? null,
      unitPrice: candidate.unitPrice ?? null,
      confidence: candidate.confidence ?? "low",
      include: candidate.include ?? true,
      category,
      location,
      actualPackageDate: candidate.actualPackageDate ?? "",
      reminderDate: suggestion.date,
      dateKind: suggestion.kind,
      duration: suggestion.duration,
      referenceSource: suggestion.source,
      referenceId: suggestion.referenceId,
      referenceProductId: candidate.referenceProductId,
      sourceUrl: suggestion.sourceUrl,
      assumptions: suggestion.assumptions,
    };
  };
  const updateReceiptRow = (id: string, patch: Partial<ReceiptRow>) => {
    setReceiptRows(current => current.map(row => row.id === id
      ? buildReceiptRow({ ...row, ...patch }, receiptPurchaseDate)
      : row));
  };
  const updateReceiptPurchaseDate = (purchaseDate: string) => {
    setReceiptPurchaseDate(purchaseDate);
    setReceiptRows(current => current.map(row => buildReceiptRow(row, purchaseDate)));
  };
  const createInventoryItem = (values: { id?: string; addedAt?: string; name: string; quantity: number | null; unit: string; location?: string; useBy?: string; cost?: number | null; category?: string; purchaseDate?: string; shelfLife?: number; notes?: string; brand?: string; packageSize?: string; barcode?: string; receiptSourceLine?: string; receiptFingerprint?: string; dateKind?: ReceiptDateKind; actualPackageDate?: string; estimatedReminderDate?: string; referenceDuration?: string; referenceSource?: string; referenceId?: string; referenceUrl?: string; storageAssumptions?: string; unitPrice?: number | null; productVariant?: string; extractionConfidence?: "high" | "medium" | "low" }): InventoryItem => ({
      id: values.id ?? crypto.randomUUID(), name: values.name.trim(), quantity: values.quantity, unit: values.unit,
      location: values.location ?? "Pantry", useBy: values.useBy ?? "", cost: values.cost ?? null,
      addedAt: values.addedAt ?? new Date().toISOString(), category: values.category ?? "Other",
      purchaseDate: values.purchaseDate ?? "", shelfLife: values.shelfLife, notes: values.notes ?? "",
      normalizedName: values.name.trim(), receiptSourceLine: values.receiptSourceLine ?? "",
      brand: values.brand ?? "", packageSize: values.packageSize ?? "", barcode: values.barcode ?? "", receiptFingerprint: values.receiptFingerprint ?? "",
      dateKind: values.dateKind, actualPackageDate: values.actualPackageDate ?? "", estimatedReminderDate: values.estimatedReminderDate ?? "",
      referenceDuration: values.referenceDuration ?? "", referenceSource: values.referenceSource ?? "",
      referenceId: values.referenceId ?? "", referenceUrl: values.referenceUrl ?? "", storageAssumptions: values.storageAssumptions ?? "",
      unitPrice: values.unitPrice ?? null, productVariant: values.productVariant ?? "", extractionConfidence: values.extractionConfidence,
    });
  const addInventory = (values: { name: string; quantity: number; unit: string; location?: string; useBy?: string; cost?: number | null; category?: string; purchaseDate?: string; shelfLife?: number; notes?: string; brand?: string; packageSize?: string; barcode?: string; receiptFingerprint?: string; dateKind?: ReceiptDateKind; actualPackageDate?: string; estimatedReminderDate?: string; referenceDuration?: string; referenceSource?: string; referenceId?: string; referenceUrl?: string; storageAssumptions?: string }) => {
    const item = createInventoryItem(values);
    setData(current => ({ ...current, inventory: [...current.inventory, item] }));
  };

  const startReceiptOcr = async (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      notify("Choose an image file for receipt OCR.");
      return;
    }
    setReceiptBusy(true);
    receiptFileRef.current = file;
    receiptOcrTextRef.current = "";
    setReceiptOcrText("");
    receiptImageHashRef.current = "";
    setReceiptRows([]);
    setReceiptFingerprint("");
    setReceiptPurchaseDate("");
    setReceiptTotal("");
    setReceiptMerchant("");
    setReceiptAutoSaved(false);
    setReceiptError("");
    try {
      const imageDigest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
      receiptImageHashRef.current = Array.from(new Uint8Array(imageDigest), value => value.toString(16).padStart(2, "0")).join("");
      const Tesseract = await import("tesseract.js");
      const ocrImage = await preprocessReceiptForOcr(file);
      const { data: result } = await Tesseract.recognize(ocrImage, "eng");
      receiptOcrTextRef.current = result.text;
      setReceiptOcrText(result.text);
      const lineKey = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
      const lineScores = new Map((result.blocks ?? []).flatMap(block => block.paragraphs.flatMap(paragraph =>
        paragraph.lines.map(line => [lineKey(line.text), line.confidence] as const))));
      const purchaseDate = parseIndianReceiptDate(result.text);
      const total = parseReceiptTotal(result.text);
      const extracted = parseReceiptLines(result.text).map((line, index) => {
        const ocrConfidence = lineScores.get(lineKey(line.sourceLine));
        const confidence = ocrConfidence === undefined ? line.confidence
          : ocrConfidence < 45 ? "low"
            : ocrConfidence < 65 && line.confidence === "high" ? "medium" : line.confidence;
        return buildReceiptRow({
          ...line,
          id: `ocr-${index}`,
          brand: "",
          confidence,
          include: confidence !== "low" && !needsFoodReview(line.name),
        }, purchaseDate);
      });
      setReceiptPurchaseDate(purchaseDate);
      setReceiptTotal(total === null ? "" : total.toFixed(2));
      setReceiptMerchant("");
      const fingerprint = await makeReceiptFingerprint({
        date: purchaseDate,
        total,
        merchant: "",
        imageHash: receiptImageHashRef.current,
        rows: extracted,
      });
      setReceiptFingerprint(fingerprint);
      setReceiptRows(extracted);
      if (receiptAiConsent && authenticated && supabase ) {
        await enhanceReceiptWithAi({ rows: extracted, purchaseDate, fingerprint });
        return;
      }
      if (extracted.length === 0) notify("No clear item lines found. Try Gemini extraction or add groceries manually.");
      else if (receiptHasImportableGroceries(extracted, result.text)) await saveReceiptRows({ rows: extracted, purchaseDate, total: receiptReadyForAutoImport(extracted, total, purchaseDate, result.text, localDateKey(new Date())) ? total : null, merchant: "", fingerprint, automatic: true });
      else setReceiptError("Review required: check the date, items and receipt total before importing.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Receipt OCR failed.";
      setReceiptError(message);
      notify(message);
      if (receiptAiConsent && authenticated && supabase) await enhanceReceiptWithAi({ rows: [], purchaseDate: "", fingerprint: "" });
    } finally {
      setReceiptBusy(false);
    }
  };

  const enhanceReceiptWithAi = async (initial?: { rows: ReceiptRow[]; purchaseDate: string; fingerprint: string }) => {
    const file = receiptFileRef.current;
    if (!file) {
      setReceiptError("Scan a receipt image first.");
      return;
    }
    if (!receiptAiConsent) {
      setReceiptError("Confirm the receipt-specific notice before sending it to Google Gemini.");
      return;
    }
    if (!authenticated || !supabase) {
      setReceiptError("AI receipt extraction requires a signed-in account. On-device OCR and storage references remain available.");
      return;
    }

    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (sessionError || !token) {
      setReceiptError("Your session has expired. Sign in again, or review the OCR rows and retry import.");
      return;
    }
    setReceiptEnhanceBusy(true);
    setReceiptError("");
    try {
      const aiImage = await prepareReceiptForAi(file);
      const bytes = new Uint8Array(await aiImage.arrayBuffer());
      let binary = "";
      for (let offset = 0; offset < bytes.length; offset += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
      }
      const response = await fetch("/api/ai/receipt", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ image: btoa(binary), mimeType: aiImage.type, ocrText: receiptOcrTextRef.current.slice(0,20000), receiptAiConsent: true }),
        signal: AbortSignal.timeout(90000),
      });
      const result = await response.json() as {
        merchant?: string; receiptNumber?: string; purchaseDate?: string; purchaseTime?: string; currency?: string; paymentStatus?: string;
        printedProductCount?: number | null; printedTotalQuantity?: number | null; subtotal?: number | null;
        discounts?: number | null; taxes?: number | null; roundOff?: number | null; total?: number | null;
        items?: Array<{
          sourceLine: string; originalDescription?: string; name: string; brand: string; variant?: string;
          quantity: number | null; unit: string; packageSize: string; barcode: string;
          unitPrice?: number | null; lineAmount?: number | null; price: number | null;
          extractionConfidence?: "high" | "medium" | "low"; validationStatus?: "validated" | "review";
          category: string; storage: StorageLocation; actualPackageDate: string;
          referenceId?: string;
        }>;
        error?: string;
      };
      if (!response.ok) throw new Error(result.error || `AutoFresh extraction failed (HTTP ${response.status}).`);
      if (!Array.isArray(result.items)) throw new Error("AutoFresh returned an invalid receipt item list.");
      if (result.paymentStatus === "unpaid") { receiptOcrTextRef.current += "\nPayment status: unpaid"; setReceiptOcrText(receiptOcrTextRef.current); }
      const purchaseDate = result.purchaseDate && /^\d{4}-\d{2}-\d{2}$/.test(result.purchaseDate) ? result.purchaseDate : (initial?.purchaseDate ?? receiptPurchaseDate);
      const total = typeof result.total === "number" && Number.isFinite(result.total) && result.total >= 0
        ? result.total : parseReceiptTotal(receiptOcrTextRef.current);
      const catalogMatches = new Map<string, string>();
      let catalogLookupFailed = false;
      const barcodeCandidates = result.items.filter(item => {
        const code = typeof item.barcode === "string" ? item.barcode.trim() : "";
        const lineDigits = (typeof item.sourceLine === "string" ? item.sourceLine : "").replace(/\D/g, "");
        return /^\d{8,14}$/.test(code) && lineDigits.includes(code) && receiptOcrTextRef.current.replace(/\D/g, "").includes(code);
      }).slice(0, 8);
      for (const item of barcodeCandidates) {
        const code = item.barcode.trim();
        try {
          const response = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name`);
          if (!response.ok) throw new Error(`Open Food Facts returned ${response.status}`);
          const lookup = await response.json() as { status?: number; product?: { product_name?: string } };
          if (lookup.status === 1 && typeof lookup.product?.product_name === "string") {
            catalogMatches.set(code, lookup.product.product_name);
          }
        } catch {
          catalogLookupFailed = true;
        }
      }
      const aiRows = result.items.filter(item => typeof item.name === "string" && item.name.trim()).map((item, index) => buildReceiptRow({
        id: `gemini-${index}`,
        sourceLine: typeof item.sourceLine === "string" ? item.sourceLine : typeof item.originalDescription === "string" ? item.originalDescription : item.name,
        name: item.name.trim(),
        brand: typeof item.brand === "string" ? item.brand : "",
        variant: typeof item.variant === "string" ? item.variant : "",
        quantity: typeof item.quantity === "number" && Number.isFinite(item.quantity) && item.quantity > 0 ? item.quantity : null,
        unit: typeof item.unit === "string" && item.unit.trim() ? item.unit : "item",
        packageSize: typeof item.packageSize === "string" ? item.packageSize : "",
        unitPrice: typeof item.unitPrice === "number" && Number.isFinite(item.unitPrice) && item.unitPrice >= 0 ? item.unitPrice : null,
        barcode: typeof item.barcode === "string" && /^\d{8,14}$/.test(item.barcode.trim()) ? item.barcode.trim() : "",
        catalogMatch: typeof item.barcode === "string" ? catalogMatches.get(item.barcode.trim()) ?? "" : "",
        price: typeof item.lineAmount === "number" && Number.isFinite(item.lineAmount) && item.lineAmount >= 0
          ? item.lineAmount
          : typeof item.price === "number" && Number.isFinite(item.price) && item.price >= 0 ? item.price : null,
        confidence: item.validationStatus === "review" ? "low"
          : item.extractionConfidence === "high" || item.extractionConfidence === "medium" ? item.extractionConfidence : "low",
        category: categorizeReceiptItem(item.name, item.category),
        location: item.storage,
        actualPackageDate: typeof item.actualPackageDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.actualPackageDate) ? item.actualPackageDate : "",
        referenceProductId: typeof item.referenceId === "string" && /^foodkeeper:\d+$/.test(item.referenceId) ? item.referenceId : undefined,
        include: item.validationStatus !== "review" && item.extractionConfidence !== "low" && !needsFoodReview(item.name),
      }, purchaseDate));
      // AI re-reads the original image. Do not resurrect rejected OCR headers or duplicate rows.
      const extracted = aiRows;
      if (!extracted.length) throw new Error("AutoFresh could not identify confident grocery rows. Your on-device OCR candidates were not replaced.");
      setReceiptRows(extracted);
      setReceiptPurchaseDate(purchaseDate);
      setReceiptMerchant(typeof result.merchant === "string" ? result.merchant : "");
      setReceiptTotal(total === null ? "" : total.toFixed(2));
      if (catalogLookupFailed) notify("Open Food Facts lookup was unavailable for one or more printed barcodes; receipt details remain reviewable.");
      const fingerprint = initial ? initial.fingerprint || await makeReceiptFingerprint({ date: purchaseDate, total, merchant: result.merchant ?? "", imageHash: receiptImageHashRef.current, rows: extracted }) : receiptFingerprint || await makeReceiptFingerprint({
        date: purchaseDate, total, merchant: typeof result.merchant === "string" ? result.merchant : "",
        imageHash: receiptImageHashRef.current, rows: extracted,
      });
      setReceiptFingerprint(fingerprint);
      if (!receiptHasImportableGroceries(extracted, receiptOcrTextRef.current)) {
        setReceiptError("Review required: verify the receipt before importing.");
        return;
      }
      await saveReceiptRows({
        rows: extracted,
        purchaseDate,
        total: receiptReadyForAutoImport(extracted, total, purchaseDate, receiptOcrTextRef.current, localDateKey(new Date())) ? total : null,
        merchant: typeof result.merchant === "string" ? result.merchant : "",
        fingerprint,
        automatic: true,
      });
      if (!extracted.length) setReceiptError("No grocery items were extracted. Review the on-device OCR candidates or add groceries manually.");
    } catch (error) {
      setReceiptError(error instanceof Error ? error.message : "AutoFresh could not read this receipt.");
      if (initial?.rows.length && receiptHasImportableGroceries(initial.rows, receiptOcrTextRef.current)) {
        const total = parseReceiptTotal(receiptOcrTextRef.current);
        await saveReceiptRows({rows: initial.rows, purchaseDate: initial.purchaseDate, total: receiptReadyForAutoImport(initial.rows, total, initial.purchaseDate, receiptOcrTextRef.current, localDateKey(new Date())) ? total : null, merchant: "", fingerprint: initial.fingerprint, automatic: true});
      }
    } finally {
      setReceiptEnhanceBusy(false);
    }
  };

  const submitAuth = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAuthMessage("");
    if (!cloudAuthConfigured || !supabase) {
      setAuthMessage("Account service is currently unavailable. Please try again later or continue on this device.");
      return;
    }
    if (authMode === "create-account" && authPassword !== confirmPassword) {
      setAuthMessage("The passwords do not match.");
      return;
    }
    setAuthBusy(true);
    try {
      if (authMode === "create-account") {
        const { error } = await supabase.auth.signUp({ email: authEmail, password: authPassword, options: { data: { display_name: displayName.trim() } } });
        if (error) throw error;
        setAuthMessage("Account request submitted. Check your inbox to verify your email before signing in.");
      } else if (authMode === "reset") {
        if (recoverySession) {
          const { error } = await supabase.auth.updateUser({ password: authPassword });
          if (error) throw error;
          setRecoverySession(false);
          setAuthPassword("");
          setConfirmPassword("");
          setAuthMessage("Password updated. You can continue using Savora.");
        } else {
          const { error } = await supabase.auth.resetPasswordForEmail(authEmail, { redirectTo: `${window.location.origin}/` });
          if (error) throw error;
          setAuthMessage("If an account exists for that email, a password reset link has been sent.");
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: authEmail, password: authPassword });
        if (error) throw error;
      }
    } catch (error) {
      setAuthMessage(error instanceof Error ? error.message : "Authentication request failed.");
    } finally {
      setAuthBusy(false);
    }
  };

  const signOut = async () => {
    try {
      localStorage.removeItem(chatStorageKey);
      localStorage.removeItem(aiConsentKey);
    } catch (error) {
      console.error("Could not clear local Savora AI data on sign out", error);
      notify("Could not clear saved Savora AI conversation from this browser.");
    }
    if (supabase && authenticated) {
      const { error } = await supabase.auth.signOut();
      if (error) {
        notify(`Sign out failed: ${error.message}`);
        return;
      }
    } else {
      setAuthenticated(false);
      setUserEmail("");
      setUserId("");
      setUserName("");
      setUserCreatedAt("");
      setEmailVerified(false);
      localStorage.removeItem("savora-local-session");
      setLocalSession(false);
    }
    setChatMessages([]);
    setChatInput("");
    setAiDataConsent(false);
    setAccountMessage("");
    setPreferenceError("");
    setMenuOpen(false);
    navigateTo("Today");
  };

  const openAccountDetails = () => {
    setProfileNameDraft(userName);
    setEmailDraft("");
    setPhoneDraft(data.preferences.phone);
    setCountryDraft(data.preferences.country);
    setAccountMessage("");
    navigateTo("Account");
  };

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = profileNameDraft.trim();
    if (!name || name.length < 2 || name.length > 120 || !supabase || !authenticated) {
      setAccountMessage("A valid name and signed-in cloud account are required.");
      return;
    }
    setAccountBusy(true);
    setAccountMessage("");
    try {
      const { error } = await supabase.auth.updateUser({ data: { display_name: name } });
      if (error) throw error;
      const profileResult = await supabase.from("profiles").update({ display_name: name }).eq("id", userId);
      if (profileResult.error) throw profileResult.error;
      setUserName(name);
      setAccountMessage("Profile name updated.");
    } catch (error) {
      setAccountMessage(error instanceof Error ? error.message : "Profile could not be updated.");
    } finally {
      setAccountBusy(false);
    }
  };

  const requestEmailChange = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supabase || !authenticated || !emailDraft.trim()) return;
    setAccountBusy(true);
    setAccountMessage("");
    try {
      const { error } = await supabase.auth.updateUser({ email: emailDraft.trim() });
      if (error) throw error;
      setEmailDraft("");
      setAccountMessage("Email change requested. Confirm the verification message from Supabase before the new address takes effect.");
    } catch (error) {
      setAccountMessage(error instanceof Error ? error.message : "Email change could not be requested.");
    } finally {
      setAccountBusy(false);
    }
  };

  const requestPasswordReset = async () => {
    if (!supabase || !userEmail) {
      setAccountMessage("Password recovery is available for signed-in cloud accounts.");
      return;
    }
    setAccountBusy(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(userEmail, { redirectTo: `${window.location.origin}/` });
      if (error) throw error;
      setAccountMessage("If the account is eligible, Supabase will send a password reset link.");
    } catch (error) {
      setAccountMessage(error instanceof Error ? error.message : "Password reset could not be requested.");
    } finally {
      setAccountBusy(false);
    }
  };

  const saveContactDetails = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (authenticated && (!navigator.onLine || syncBlockedRef.current)) {
      setAccountMessage("Contact details were not changed because cloud sync is unavailable. Reconnect or retry before saving.");
      return;
    }
    setData(current => ({
      ...current,
      preferences: { ...current.preferences, phone: phoneDraft.trim(), country: countryDraft.trim(), updatedAt: new Date().toISOString() },
    }));
    setAccountMessage("Contact details submitted. Confirm the Saved sync status before leaving.");
  };

  const changePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supabase || !authenticated || !userEmail || currentPassword.length < 1 || newPassword.length < 8) {
      setAccountMessage("Enter your current password and a new password with at least 8 characters.");
      return;
    }
    setAccountBusy(true);
    setAccountMessage("");
    try {
      const reauthenticated = await supabase.auth.signInWithPassword({ email: userEmail, password: currentPassword });
      if (reauthenticated.error) throw new Error("Current password could not be verified.");
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setCurrentPassword("");
      setNewPassword("");
      setAccountMessage("Password updated.");
    } catch (error) {
      setAccountMessage(error instanceof Error ? error.message : "Password could not be updated.");
    } finally {
      setAccountBusy(false);
    }
  };

  const exportUserData = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      account: { email: userEmail, displayName: userName, userId, createdAt: userCreatedAt || null },
      appData: data,
    };
    const file = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = `savora-data-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setToast("Your Savora data export was downloaded.");
  };

  const copyFeedbackTemplate = async () => {
    try {
      await navigator.clipboard.writeText(`Savora feedback\n\nPage: ${view}\nWhat happened or what would you like to suggest?\n`);
      notify("Feedback template copied. Send it through your preferred channel.");
    } catch (error) {
      notify(error instanceof Error ? `Could not copy feedback: ${error.message}` : "Could not copy feedback.");
    }
  };

  const savePersonalization = (preferences: UserPreferences, budget: number | null) => {
    const declaredAllergies = [
      ...preferences.allergies.filter(item => item !== "No known allergies" && item !== "Prefer not to answer"),
      ...preferences.otherAllergies.split(",").map(item => item.trim()).filter(Boolean),
    ];
    const dietarySummary = [
      preferences.eatingStyle,
      ...preferences.dietaryRestrictions.filter(item => item !== "Custom"),
      preferences.otherDietaryPreferences,
      preferences.cuisines.length ? `Favourite cuisines: ${preferences.cuisines.join(", ")}` : "",
      preferences.dislikedIngredients ? `Dislikes: ${preferences.dislikedIngredients}` : "",
      preferences.cookingTime ? `Preferred cooking time: ${preferences.cookingTime}` : "",
      preferences.equipment.length ? `Available equipment: ${preferences.equipment.join(", ")}` : "",
    ].filter(Boolean).join("; ").slice(0, 500);
    const allergySummary = declaredAllergies.join(", ").slice(0, 500);
    setPlannerHouseholdSize(String(preferences.householdSize));
    setPlannerPreferences(dietarySummary);
    setPlannerAllergiesDraft(declaredAllergies.join(", "));
    const preferredStorage = preferences.storageHabits.find(item => ["Fridge", "Freezer", "Pantry"].includes(item));
    if (preferredStorage) setLocation(preferredStorage);
    if (budget !== null) setBudgetInput(String(budget));
    setPreferenceError("");
    setPreferenceSaving(true);
    const destination = preferenceReturnView;
    setData(current => ({
      ...current,
      householdSize: preferences.householdSize,
      dietaryPreferences: dietarySummary,
      allergies: allergySummary,
      budget: budget ?? current.budget,
      preferences,
    }));
    if (authenticated) setPendingPreferenceDestination(destination);
    else {
      setPreferenceSaving(false);
      navigateTo(destination);
      setToast("Preferences saved on this device only.");
    }
  };

  const skipOnboarding = () => {
    setData(current => ({
      ...current,
      preferences: { ...current.preferences, onboardingStatus: "skipped", onboardingStep: 0, updatedAt: new Date().toISOString() },
    }));
    navigateTo("Today");
  };

  const submitNewItem = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim() || Number(quantity) <= 0) return;
    const values = { name: name.trim(), quantity: Number(quantity), unit, location, useBy, cost: cost.trim() ? Number(cost) : null, category, purchaseDate, shelfLife: Number(shelfLife) || undefined, notes: itemNotes.trim() };
    if (editingItemId) {
      setData(current => ({ ...current, inventory: current.inventory.map(item => {
        if (item.id !== editingItemId) return item;
        const dateChanged = values.useBy !== item.useBy;
        const estimateConditionChanged = item.dateKind === "estimated_storage_reminder"
          && (values.location !== item.location || values.purchaseDate !== item.purchaseDate);
        return {
          ...item,
          ...values,
          ...(dateChanged && !estimateConditionChanged ? { dateKind: undefined, actualPackageDate: "", estimatedReminderDate: "" } : {}),
          ...(estimateConditionChanged ? {
            useBy: dateChanged ? values.useBy : "",
            dateKind: dateChanged ? undefined : "date_unavailable" as const,
            actualPackageDate: dateChanged ? "" : item.actualPackageDate,
            estimatedReminderDate: "",
            referenceDuration: "",
            referenceSource: "",
            storageAssumptions: "",
          } : {}),
        };
      }) }));
      notify("Grocery batch updated.");
    } else {
      addInventory(values);
      notify("Added to your kitchen.");
    }
    setName(""); setQuantity("1"); setUnit("pcs"); setUseBy(""); setCost(""); setCategory("Other"); setPurchaseDate(""); setShelfLife(""); setItemNotes(""); setEditingItemId(null); setShowItemForm(false);
  };

  const editInventoryItem = (item: InventoryItem) => {
    setEditingItemId(item.id);
    setName(item.name); setQuantity(item.quantity === null ? "" : String(item.quantity)); setUnit(item.unit);
    setLocation(item.location); setUseBy(item.useBy); setCost(item.cost === null ? "" : String(item.cost));
    setCategory(item.category ?? "Other"); setPurchaseDate(item.purchaseDate ?? "");
    setShelfLife(item.shelfLife ? String(item.shelfLife) : ""); setItemNotes(item.notes ?? "");
    setShowItemForm(true);
  };

  const addProduct = () => {
    if (!product) return;
    addInventory({ name: product.name, quantity: 1, unit: "pcs", location: "Pantry" });
    setProduct(null); setBarcode(""); notify("Product added. Adjust its quantity and details in your kitchen.");
  };

  const syncReceiptBaseData = async (baseData: AppData) => {
    const client = supabase;
    if (!client || !userId || !navigator.onLine) {
      throw new Error("Cloud sync is unavailable. Receipt items are retained; reconnect and retry.");
    }
    if (loadedFor !== storageKey) {
      throw new Error("Your cloud kitchen is still loading. Receipt items are retained; retry when loading finishes.");
    }
    if (cloudConflictRef.current) {
      throw new Error("Your cloud data changed elsewhere. Reload the latest kitchen data before retrying this receipt.");
    }
    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    if (sessionError || !sessionData.session?.access_token) {
      throw new Error("Your session expired. Receipt items are retained; sign in again and retry the import.");
    }

    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    await pendingCloudSaveRef.current;

    const { data: remoteRow, error: readError } = await client.from("savora_user_data")
      .select("data,revision").eq("user_id", userId).maybeSingle();
    if (readError) throw new Error(`Could not check cloud sync before import: ${readError.message}`);

    const remoteData = remoteRow?.data ? normalizeData(remoteRow.data) : EMPTY;
    const remoteRevision = remoteRow?.revision ?? 0;
    const serialized = JSON.stringify(baseData);
    if (JSON.stringify(remoteData) === serialized) {
      remoteRevisionRef.current = remoteRevision;
      lastPersistedRef.current = serialized;
      cloudDirtyRef.current = false;
      cloudConflictRef.current = false;
      syncBlockedRef.current = false;
      setHasUnsyncedChanges(false);
      setSyncConflict(false);
      setCloudStatus("saved");
      return;
    }

    const expectedRevision = remoteRevisionRef.current;
    if (expectedRevision === null || expectedRevision !== remoteRevision || !lastPersistedRef.current) {
      throw new Error("Cloud data changed since your last sync. Your receipt is retained; reload the latest kitchen data, then retry.");
    }
    if (!cloudDirtyRef.current && serialized === lastPersistedRef.current) {
      throw new Error("Cloud data has newer changes that are not in this view. Your receipt is retained; reload the latest kitchen data, then retry.");
    }

    setCloudStatus("syncing");
    const result = remoteRevision === 0
      ? await client.from("savora_user_data").insert({ user_id: userId, data: baseData, revision: 1 }).select("revision").maybeSingle()
      : await client.from("savora_user_data").update({ data: baseData, revision: remoteRevision + 1 })
        .eq("user_id", userId).eq("revision", remoteRevision).select("revision").maybeSingle();
    if (result.error) {
      setCloudStatus("error");
      throw new Error(`Your pending kitchen changes could not sync before import: ${result.error.message}. Receipt items are retained; retry after resolving sync.`);
    }
    if (!result.data || typeof result.data.revision !== "number") {
      const { data: latestRow, error: latestReadError } = await client.from("savora_user_data")
        .select("data,revision").eq("user_id", userId).maybeSingle();
      if (latestReadError) {
        setCloudStatus("error");
        throw new Error(`Cloud sync changed during import preparation: ${latestReadError.message}. Receipt items are retained; retry.`);
      }
      const latestData = latestRow?.data ? normalizeData(latestRow.data) : EMPTY;
      if (!latestRow || JSON.stringify(latestData) !== serialized) {
        setCloudStatus("error");
        throw new Error("Cloud data changed during sync. Your receipt is retained; reload the latest kitchen data, then retry.");
      }
      remoteRevisionRef.current = latestRow.revision;
    } else {
      remoteRevisionRef.current = result.data.revision;
    }
    lastPersistedRef.current = serialized;
    cloudDirtyRef.current = false;
    cloudConflictRef.current = false;
    syncBlockedRef.current = false;
    setHasUnsyncedChanges(false);
    setSyncConflict(false);
    setCloudStatus("saved");
  };

  async function saveReceiptRows(options?: {
    rows?: ReceiptRow[];
    purchaseDate?: string;
    total?: number | null;
    merchant?: string;
    fingerprint?: string;
    replaceExisting?: boolean;
    confirmed?: boolean;
    automatic?: boolean;
  }) {
    if (receiptSaveBusy || receiptSaveLockRef.current) return;
    receiptSaveLockRef.current = true;
    setReceiptSaveBusy(true);
    setReceiptError("");
    try {
      if (receiptIsUnpaid(receiptOcrTextRef.current)) throw new Error("This invoice is unpaid. It cannot be imported as a completed grocery purchase.");
      const baseData = latestDataRef.current;
      const sourceRows = options?.rows ?? receiptRows;
      const rows = sourceRows.filter(row => row.include && row.name.trim()
        && (row.quantity === null || (Number.isFinite(row.quantity) && row.quantity > 0))
        && (row.price === null || (Number.isFinite(row.price) && row.price >= 0)));
      if (!rows.length) throw new Error("No valid grocery lines were found to import. Review the receipt or try Gemini extraction.");
      const rawPurchaseDate = options?.purchaseDate ?? receiptPurchaseDate;
      const purchaseDate = options?.automatic && rawPurchaseDate > localDateKey(new Date()) ? "" : rawPurchaseDate;
      if (purchaseDate && purchaseDate > localDateKey(new Date())) throw new Error("Enter a valid purchase date before importing.");
      if (!purchaseDate && !options?.confirmed && !options?.automatic) throw new Error("Review and confirm the selected groceries before importing without a purchase date.");
      const merchant = options?.merchant ?? receiptMerchant;
      const total = !purchaseDate ? null : options && "total" in options
        ? options.total ?? null
        : receiptTotal.trim() ? Number(receiptTotal) : null;
      if (total !== null && (!Number.isFinite(total) || total < 0)) {
        throw new Error("Receipt total must be a non-negative amount. The groceries remain available to retry.");
      }
      const fingerprint = options?.fingerprint || receiptFingerprint || await makeReceiptFingerprint({
        date: purchaseDate,
        total,
        merchant,
        imageHash: receiptImageHashRef.current,
        rows: sourceRows,
      });
      const previousImport = baseData.receiptImports.find(item => item.fingerprint === fingerprint);
      const hasLinkedGroceries = baseData.inventory.some(item => item.receiptFingerprint === fingerprint);
      const restoringMissingGroceries = Boolean(previousImport && !previousImport.undoneAt && !hasLinkedGroceries && options?.confirmed);
      const replaceExisting = options?.replaceExisting === true || Boolean(options?.confirmed && previousImport?.undoneAt) || restoringMissingGroceries;
      if (!replaceExisting && previousImport?.undoneAt) {
        throw new Error("This receipt import was undone earlier. Duplicate protection will not automatically add it again.");
      }
      if (!replaceExisting && previousImport) {
        const alreadySaved = baseData.inventory.filter(item => item.receiptFingerprint === fingerprint).length;
        if (alreadySaved) {
          setReceiptAutoSaved(true);
          notify("This receipt was already imported. No duplicate groceries or expense were added.");
          return;
        }
        setReceiptError("This receipt was recorded before, but its groceries are no longer in Kitchen. If you still have them, select the items and press Restore selected groceries.");
        return;
      }

      const now = new Date().toISOString();
      const imports = previousImport
        ? baseData.receiptImports.map(item => item.fingerprint === fingerprint
          ? { ...item, purchaseDate: restoringMissingGroceries ? item.purchaseDate : purchaseDate, total: restoringMissingGroceries ? item.total : total, itemCount: rows.length, undoneAt: "" }
          : item)
        : [...baseData.receiptImports, { fingerprint, importedAt: now, purchaseDate, total, itemCount: rows.length }];
      const priorItems = baseData.inventory.filter(item => item.receiptFingerprint === fingerprint);
      const inventoryAdditions: InventoryItem[] = rows.map(row => {
        const prior = replaceExisting
          ? priorItems.find(item => normalized(item.name) === normalized(row.name))
          : undefined;
        return createInventoryItem({
          id: prior?.id,
          addedAt: prior?.addedAt ?? now,
          name: row.name,
          quantity: row.quantity,
          unit: row.unit || "item",
          location: row.location,
          category: row.category,
          purchaseDate,
          actualPackageDate: row.actualPackageDate,
          estimatedReminderDate: row.dateKind === "estimated_storage_reminder" ? row.reminderDate : "",
          useBy: row.reminderDate,
          dateKind: row.dateKind,
          referenceDuration: row.duration,
          referenceSource: row.referenceSource,
          referenceId: row.referenceId,
          referenceUrl: row.sourceUrl,
          storageAssumptions: row.assumptions,
          cost: row.price,
          unitPrice: row.unitPrice,
          extractionConfidence: row.confidence,
          brand: row.brand,
          productVariant: row.variant,
          packageSize: row.packageSize,
          barcode: row.barcode,
          receiptSourceLine: row.sourceLine,
          receiptFingerprint: fingerprint,
          notes: "",
        });
      });
      const nextData: AppData = {
        ...baseData,
        inventory: [
          ...(replaceExisting ? baseData.inventory.filter(item => item.receiptFingerprint !== fingerprint) : baseData.inventory),
          ...inventoryAdditions,
        ],
        expenses: restoringMissingGroceries ? baseData.expenses : total === null ? baseData.expenses.filter(item => item.receiptId !== fingerprint) : [{
          id: `receipt:${fingerprint}`,
          name: merchant.trim() || "Grocery receipt",
          amount: total,
          date: purchaseDate,
          receiptId: fingerprint,
        }, ...baseData.expenses.filter(item => item.receiptId !== fingerprint)],
        receiptImports: imports,
      };

      if (authenticated) {
        const client = supabase;
        if (!client) throw new Error("Cloud sync is unavailable. Receipt items are retained; retry when your account reconnects.");
        await syncReceiptBaseData(baseData);
        const { data: sessionData, error: sessionError } = await client.auth.getSession();
        const token = sessionData.session?.access_token;
        if (sessionError || !token) throw new Error("Your session expired. Receipt items are retained; sign in again and retry the import.");
        if (replaceExisting) {
          const expectedRevision = remoteRevisionRef.current;
          if (expectedRevision === null) throw new Error("Cloud revision is unavailable. Reload your account and retry.");
          const result = await client.from("savora_user_data").update({ data: nextData, revision: expectedRevision + 1 })
            .eq("user_id", userId).eq("revision", expectedRevision).select("revision").maybeSingle();
          if (result.error) throw new Error(result.error.message || "Updated receipt items could not be saved to your account.");
          if (!result.data || typeof result.data.revision !== "number") throw new Error("Cloud data changed during receipt update. Reload and retry.");
          remoteRevisionRef.current = result.data.revision;
        } else {
          const result = await client.rpc("savora_import_receipt", {
            p_fingerprint: fingerprint,
            p_expected_revision: remoteRevisionRef.current ?? 0,
            p_data: nextData,
            p_purchase_date: purchaseDate || null,
            p_total: total,
            p_item_count: rows.length,
          });
          if (result.error) {
            if (result.error.code === "PGRST202" || /savora_import_receipt/i.test(result.error.message)) {
              throw new Error("Cloud receipt import is unavailable until migration 202612020001 is applied. Receipt items are retained; retry after setup.");
            }
            throw new Error(result.error.message || "Receipt could not be saved to your account.");
          }
          const rpcResult = result.data as { status?: string; revision?: number } | null;
          if (rpcResult?.status === "duplicate") {
            const { data: savedRow, error: savedRowError } = await client
              .from("savora_user_data").select("data,revision").eq("user_id", userId).maybeSingle();
            if (savedRowError || !savedRow || typeof savedRow.revision !== "number") {
              throw new Error(savedRowError?.message || "Receipt already exists in cloud storage, but My Kitchen could not refresh. Retry after checking sync.");
            }
            const refreshedData = normalizeData(savedRow.data);
            remoteRevisionRef.current = savedRow.revision;
            lastPersistedRef.current = JSON.stringify(refreshedData);
            latestDataRef.current = refreshedData;
            cloudDirtyRef.current = false;
            cloudConflictRef.current = false;
            setHasUnsyncedChanges(false);
            setSyncConflict(false);
            setCloudStatus("saved");
            setDataInternal(refreshedData);
            setReceiptAutoSaved(refreshedData.inventory.some(item => item.receiptFingerprint === fingerprint));
            notify("This receipt was already imported. My Kitchen was refreshed without adding duplicates.");
            return;
          }
          if (rpcResult?.status !== "saved" || typeof rpcResult.revision !== "number") {
            throw new Error("Cloud returned an unexpected import result. Check sync status before retrying.");
          }
          remoteRevisionRef.current = rpcResult.revision;
        }
        lastPersistedRef.current = JSON.stringify(nextData);
        latestDataRef.current = nextData;
        cloudDirtyRef.current = false;
        cloudConflictRef.current = false;
        setHasUnsyncedChanges(false);
        setSyncConflict(false);
        setCloudStatus("saved");
        setDataInternal(nextData);
      } else {
        localStorage.setItem("savora-data-local", JSON.stringify(nextData));
        lastPersistedRef.current = JSON.stringify(nextData);
        latestDataRef.current = nextData;
        setDataInternal(nextData);
      }
      setReceiptRows(sourceRows);
      setReceiptFingerprint(fingerprint);
      setReceiptAutoSaved(true);
      const estimatedCount = rows.filter(row => row.dateKind === "estimated_storage_reminder").length;
      const checkCount = rows.filter(row => row.dateKind === "check_package_label" || row.dateKind === "check_storage_conditions").length;
      const expenseMessage = restoringMissingGroceries ? " Existing expense unchanged." : total === null ? " No verified expense was recorded." : ` Receipt expense recorded once.`;
      notify(`Groceries automatically added to Your Kitchen. ${rows.length} item${rows.length === 1 ? "" : "s"} imported; ${estimatedCount} estimated freshness reminder${estimatedCount === 1 ? "" : "s"} and ${checkCount} package/storage check${checkCount === 1 ? "" : "s"} assigned.${expenseMessage}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Receipt import failed. Extracted items are retained for retry.";
      setReceiptError(message);
      notify(message);
    } finally {
      setReceiptSaveBusy(false);
      receiptSaveLockRef.current = false;
    }
  }

  const undoReceiptImport = async (targetFingerprint = receiptFingerprint) => {
    if (!targetFingerprint || receiptUndoBusy || receiptSaveLockRef.current) return;
    receiptSaveLockRef.current = true;
    setReceiptUndoBusy(true);
    setReceiptError("");
    try {
      const baseData = latestDataRef.current;
      const record = baseData.receiptImports.find(item => item.fingerprint === targetFingerprint);
      if (!record || record.undoneAt) throw new Error("This receipt import is already undone or could not be found.");
      const undoneAt = new Date().toISOString();
      const nextData: AppData = {
        ...baseData,
        inventory: baseData.inventory.filter(item => item.receiptFingerprint !== targetFingerprint),
        expenses: baseData.expenses.filter(item => item.receiptId !== targetFingerprint),
        receiptImports: baseData.receiptImports.map(item => item.fingerprint === targetFingerprint ? { ...item, undoneAt } : item),
      };
      if (authenticated) {
        if (!supabase || !navigator.onLine || syncBlockedRef.current || cloudDirtyRef.current
          || JSON.stringify(baseData) !== lastPersistedRef.current) {
          throw new Error("Sync your latest cloud changes before undoing this import.");
        }
        const result = await supabase.rpc("savora_undo_receipt", {
          p_fingerprint: targetFingerprint,
          p_expected_revision: remoteRevisionRef.current ?? 0,
          p_data: nextData,
        });
        if (result.error) {
          if (result.error.code === "PGRST202" || /savora_undo_receipt/i.test(result.error.message)) {
            throw new Error("Cloud undo is unavailable until migration 202612020002 is applied.");
          }
          throw new Error(result.error.message || "Receipt import could not be undone in your account.");
        }
        const rpcResult = result.data as { status?: string; revision?: number } | null;
        if (!["undone", "already_undone"].includes(rpcResult?.status ?? "") || typeof rpcResult?.revision !== "number") {
          throw new Error("Cloud returned an unexpected undo result. Refresh My Kitchen and retry.");
        }
        if (rpcResult.status === "already_undone") {
          const { data: savedRow, error: savedRowError } = await supabase.from("savora_user_data")
            .select("data,revision").eq("user_id", userId).maybeSingle();
          if (savedRowError || !savedRow || typeof savedRow.revision !== "number") {
            throw new Error(savedRowError?.message || "Undo is already complete in the cloud, but Savora could not refresh your kitchen.");
          }
          const refreshedData = normalizeData(savedRow.data);
          remoteRevisionRef.current = savedRow.revision;
          lastPersistedRef.current = JSON.stringify(refreshedData);
          latestDataRef.current = refreshedData;
          setDataInternal(refreshedData);
        } else {
          remoteRevisionRef.current = rpcResult.revision;
          lastPersistedRef.current = JSON.stringify(nextData);
          latestDataRef.current = nextData;
          setDataInternal(nextData);
        }
        cloudDirtyRef.current = false;
        cloudConflictRef.current = false;
        setHasUnsyncedChanges(false);
        setSyncConflict(false);
        setCloudStatus("saved");
      } else {
        localStorage.setItem("savora-data-local", JSON.stringify(nextData));
        lastPersistedRef.current = JSON.stringify(nextData);
        latestDataRef.current = nextData;
        setDataInternal(nextData);
      }
      if (targetFingerprint === receiptFingerprint) setReceiptAutoSaved(false);
      notify("Receipt import undone. Only its groceries and associated receipt expense were removed.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not undo this receipt import.";
      setReceiptError(message);
      notify(message);
    } finally {
      setReceiptUndoBusy(false);
      receiptSaveLockRef.current = false;
    }
  };

  const addToShopping = (value: string, quantityValue = 1, unitValue = "pcs") => {
    if (!value.trim()) return;
    const duplicate = data.shopping.some(item => normalized(item.name) === normalized(value) && !item.checked);
    if (duplicate) {
      notify(`${value} is already on your list.`);
      return;
    }
    setData(current => ({ ...current, shopping: [...current.shopping, { id: crypto.randomUUID(), name: value.trim(), quantity: quantityValue, unit: unitValue, checked: false }] }));
  };

  const toggleFavorite = (id: string, recipe?: SavedRecipe) => {
    setData(current => {
      const removing = current.favorites.includes(id);
      return {
        ...current,
        favorites: removing ? current.favorites.filter(item => item !== id) : [...current.favorites, id],
        savedRecipes: removing
          ? current.savedRecipes.filter(item => item.id !== id)
          : recipe ? [recipe, ...current.savedRecipes.filter(item => item.id !== id)].slice(0, 100) : current.savedRecipes,
      };
    });
  };

  const addOnlineIngredientsToShopping = (recipe: OnlineRecipe) => {
    const existing = new Set(data.shopping.filter(item => !item.checked).map(item => normalized(item.name)));
    const additions = recipe.ingredients
      .filter(ingredient => !existing.has(normalized(ingredient.name)))
      .map(ingredient => ({
        id: crypto.randomUUID(),
        name: ingredient.name,
        quantity: 1,
        unit: "item",
        displayQuantity: ingredient.measure ? `As listed: ${ingredient.measure}` : "Amount not provided",
        checked: false,
      }));
    if (!additions.length) {
      notify("These ingredients are already on your shopping list.");
      return;
    }
    setData(current => ({ ...current, shopping: [...current.shopping, ...additions] }));
    notify(`Added ${additions.length} listed ingredient${additions.length === 1 ? "" : "s"} to your shopping list.`);
  };


  const kitchenStock = JSON.stringify(
    data.inventory
      .filter(item => item.name.trim() &&
        (item.quantity === null || item.quantity > 0))
      .map(({name, quantity, unit}) => ({name, quantity, unit}))
  );

  const kitchenKey = JSON.stringify([
    storageKey, kitchenStock, kitchenRetry
  ]);

  const kitchenResult =
    kitchenResponse?.key === kitchenKey
      ? kitchenResponse : null;

  useEffect(() => {
    if (
      view !== "Recipes" ||
      recipeMode !== "Kitchen" ||
      loadedFor !== storageKey ||
      chatReadyFor !== chatStorageKey ||
      !authenticated ||
      !supabase ||
      !aiDataConsent ||
      kitchenStock === "[]"
    ) return;

    const controller = new AbortController();

    const timer = window.setTimeout(async () => {
      try {
        const {data: session} =
          await supabase.auth.getSession();

        const token = session.session?.access_token;

        if (!token) {
          throw new Error("Please sign in again.");
        }

        const response = await fetch(
          "/api/ai/kitchen-recipes", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({
              inventory: JSON.parse(kitchenStock),
              aiDataConsent: true
            }),
            signal: controller.signal
          }
        );

        const result = await response.json() as {
          recipes?: GeneratedRecipe[];
          error?: string;
        };

        if (!response.ok || !Array.isArray(result.recipes)) {
          throw new Error(
            result.error || "Unable to generate recipes."
          );
        }

        if (!controller.signal.aborted) {
          setKitchenResponse({
            key: kitchenKey,
            recipes: result.recipes.map(
              recipe => generatedSavedRecipe(recipe)
            ),
            error: ""
          });
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setKitchenResponse({
            key: kitchenKey,
            recipes: [],
            error: error instanceof Error
              ? error.message : "Please try again."
          });
        }
      }
    }, 250);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    view, recipeMode, loadedFor, storageKey,
    chatReadyFor, chatStorageKey, authenticated,
    supabase, aiDataConsent, kitchenStock, kitchenKey
  ]);


  useEffect(() => {
    if (
      view !== "Recipes" ||
      recipeMode !== "Explore" ||
      !["success", "error"].includes(onlineSearchStatus) ||
      onlineRecipes.length > 0 ||
      ingredientName.trim().length < 2 ||
      groundedSearchDone ||
      !aiDataConsent ||
      !authenticated ||
      !supabase
    ) return;

    const controller = new AbortController();

    const timer = window.setTimeout(async () => {
      setGroundedSearchBusy(true);
      setGroundedSearchError("");

      try {
        const {data: session} =
          await supabase.auth.getSession();

        const token = session.session?.access_token;

        if (!token) throw new Error("Sign in again.");

        const query = [
          ingredientName.trim(),
          recipeCuisine,
          recipeCategory
        ].filter(Boolean).join(" ");

        const headers = {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        };

        let published: OnlineRecipe[] = [];

        try {
          const response = await fetch(
            "/api/recipes/grounded", {
              method: "POST",
              headers,
              body: JSON.stringify({
                query,
                aiDataConsent: true
              }),
              signal: AbortSignal.any([
                controller.signal,
                AbortSignal.timeout(25000)
              ])
            }
          );

          const result = await response.json() as {
            recipes?: OnlineRecipe[];
          };

          if (response.ok && Array.isArray(result.recipes)) {
            published = result.recipes;
          }
        } catch {
          // Continue to Gemini if Google Search fails.
        }

        if (controller.signal.aborted) return;

        setGroundedRecipes(published);

        if (!published.length) {
          setRecipeGenerating(true);

          const response = await fetch(
            "/api/ai/recipes", {
              method: "POST",
              headers,
              body: JSON.stringify({
                prompt: query,
                aiDataConsent: true
              }),
              signal: AbortSignal.any([
                controller.signal,
                AbortSignal.timeout(40000)
              ])
            }
          );

          const result = await response.json() as {
            recipe?: GeneratedRecipe;
            error?: string;
          };

          if (!response.ok || !result.recipe) {
            throw new Error(
              result.error || "Recipe generation failed."
            );
          }

          if (!controller.signal.aborted) {
            setGeneratedRecipe(result.recipe);
          }
        }

      } catch (error) {
        if (!controller.signal.aborted) {
          setGroundedSearchError(
            error instanceof Error
              ? error.message
              : "Please retry your search."
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setRecipeGenerating(false);
          setGroundedSearchBusy(false);
          setGroundedSearchDone(true);
        }
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };

  }, [
    aiDataConsent, authenticated,
    groundedSearchDone, ingredientName,
    onlineRecipes.length, onlineSearchStatus,
    recipeMode, recipeCuisine, recipeCategory,
    supabase, view
  ]);

  const savedProviderIdsNeedingRepair = data.savedRecipes
    .filter(recipe => /^(themealdb|spoonacular):\d{1,12}$/.test(recipe.id) && (!recipe.title.trim() || !recipe.ingredients.length || !recipe.instructions.length))
    .map(recipe => recipe.id);
  const legacyOnlineFavoriteIds = data.favorites.filter(id =>
    /^(themealdb|spoonacular):\d{1,12}$/.test(id)
      && !data.savedRecipes.some(recipe => recipe.id === id && recipe.title.trim() && recipe.ingredients.length && recipe.instructions.length),
  );
  const legacyFavoriteLookupKey = [...new Set([...legacyOnlineFavoriteIds, ...savedProviderIdsNeedingRepair])].join(",");
  useEffect(() => {
    if (loadedFor !== storageKey || view !== "Recipes" || recipeMode !== "Saved") return;
    if (!legacyFavoriteLookupKey) {
      const frame = window.requestAnimationFrame(() => {
        setFavoriteLookupBusy(false);
        setFavoriteLookupError("");
      });
      return () => window.cancelAnimationFrame(frame);
    }
    const ids = legacyFavoriteLookupKey.split(",");
    const controller = new AbortController();
    const statusFrame = window.requestAnimationFrame(() => {
      setFavoriteLookupBusy(true);
      setFavoriteLookupError("");
    });
    void (async () => {
      try {
        for (let offset = 0; offset < ids.length; offset += 8) {
          const response = await fetch("/api/recipes/lookup", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ favorites: ids.slice(offset, offset + 8) }),
            signal: controller.signal,
          });
          const result = await response.json() as { recipes?: OnlineRecipe[]; missingIds?: string[]; warning?: string; error?: string };
          if (!response.ok) throw new Error(result.error || `Saved recipe lookup failed (HTTP ${response.status}).`);
          setLegacyOnlineRecipes(current => {
            const combined = [...current, ...(result.recipes ?? [])];
            return combined.filter((recipe, index) => combined.findIndex(item => item.id === recipe.id && item.provider === recipe.provider) === index);
          });
          if (result.missingIds?.length) setFavoriteLookupError(`${result.missingIds.length} saved provider recipe${result.missingIds.length === 1 ? " could not" : "s could"} no longer be loaded.`);
          if (result.warning) setFavoriteLookupError(result.warning);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          console.error("Could not restore saved provider recipes", error);
          setFavoriteLookupError(error instanceof Error ? error.message : "Saved provider recipes could not be restored.");
        }
      } finally {
        if (!controller.signal.aborted) {
          window.cancelAnimationFrame(statusFrame);
          setFavoriteLookupBusy(false);
        }
      }
    })();
    return () => {
      controller.abort();
      window.cancelAnimationFrame(statusFrame);
    };
  }, [legacyFavoriteLookupKey, loadedFor, recipeMode, storageKey, view]);

  const legacyLocalSavedRecipes = data.favorites.flatMap(id => {
    if (!id.startsWith("local:")) return [];
    const recipe = recipes.find(item => `local:${item.id}` === id);
    return recipe ? [localSavedRecipe(recipe)] : [];
  });
  const restoredProviderRecipes = new Map(legacyOnlineRecipes.map(recipe => {
    const restored = onlineSavedRecipe(recipe);
    return [restored.id, restored] as const;
  }));
  useEffect(() => {
    if (loadedFor !== storageKey) return;
    const restoredProviderRecipes = new Map(legacyOnlineRecipes.map(recipe => {
      const restored = onlineSavedRecipe(recipe);
      return [restored.id, restored] as const;
    }));
    const restoredLocalRecipes = new Map<string, SavedRecipe>(recipes.map(recipe => [
      `local:${recipe.id}`,
      localSavedRecipe(recipe),
    ] as const));
    setData(current => {
      let changed = false;
      const savedRecipes = current.savedRecipes.map(recipe => {
        const restored = restoredProviderRecipes.get(recipe.id) ?? restoredLocalRecipes.get(recipe.id);
        if (!restored) return recipe;
        const repaired = mergeSavedRecipeMetadata(recipe, restored);
        if (repaired.title !== recipe.title || repaired.image !== recipe.image || repaired.provider !== recipe.provider
          || repaired.sourceUrl !== recipe.sourceUrl || repaired.attributionUrl !== recipe.attributionUrl
          || repaired.cookingMinutes !== recipe.cookingMinutes || repaired.servings !== recipe.servings
          || repaired.ingredients !== recipe.ingredients || repaired.instructions !== recipe.instructions) changed = true;
        return repaired;
      });
      return changed ? { ...current, savedRecipes } : current;
    });
  }, [data.savedRecipes, legacyOnlineRecipes, loadedFor, setData, storageKey]);
  const storedSavedRecipes = data.savedRecipes.map(recipe => {
    const localRecipe = recipe.id.startsWith("local:")
      ? recipes.find(item => `local:${item.id}` === recipe.id)
      : undefined;
    const restored = restoredProviderRecipes.get(recipe.id) ?? (localRecipe
      ? localSavedRecipe(localRecipe)
      : undefined);
    return restored
      ? mergeSavedRecipeMetadata(recipe, restored)
      : recipe;
  });
  const legacyOnlineSavedRecipes = legacyOnlineRecipes
    .filter(recipe => data.favorites.includes(`${recipe.provider}:${recipe.id}`) && !data.savedRecipes.some(saved => saved.id === `${recipe.provider}:${recipe.id}`))
    .map(onlineSavedRecipe);
  const savedRecipes = [...storedSavedRecipes, ...legacyLocalSavedRecipes.filter(item => !storedSavedRecipes.some(saved => saved.id === item.id)), ...legacyOnlineSavedRecipes]
    .filter((recipe, index, list) => recipe.title.trim() && list.findIndex(item => item.id === recipe.id) === index);

  const requiredIngredient = (recipe: Recipe, ingredient: Recipe["ingredients"][number]) =>
    ingredient.quantity * servings / recipe.servings;

  const cookRecipe = () => {
    if (!selectedRecipe) return;
    const shortages = selectedRecipe.ingredients.filter(ingredient =>
      inventoryAmount(data.inventory, { ...ingredient, quantity: requiredIngredient(selectedRecipe, ingredient) }) <
      toBase(requiredIngredient(selectedRecipe, ingredient), ingredient.unit).quantity,
    );
    if (shortages.length) {
      notify(`Not enough ${shortages.map(item => item.name).join(", ")}. Add the missing items before cooking.`);
      return;
    }
    setData(current => {
      const inventory = current.inventory.map(item => ({ ...item }));
      selectedRecipe.ingredients.forEach(ingredient => {
        const needed = toBase(requiredIngredient(selectedRecipe, ingredient), ingredient.unit);
        const eligible = inventory.filter((item): item is InventoryItem & { quantity: number } => item.quantity !== null
          && ingredientKey(item.name) === ingredientKey(ingredient.name)
          && toBase(item.quantity, item.unit).unit === needed.unit)
          .sort((a, b) => (a.useBy || "9999").localeCompare(b.useBy || "9999"));
        let remainingBase = needed.quantity;
        for (const batch of eligible) {
          if (remainingBase <= 0) break;
          const base = toBase(batch.quantity, batch.unit);
          const used = Math.min(base.quantity, remainingBase);
          const left = base.quantity - used;
          batch.quantity = left / base.factor;
          remainingBase -= used;
        }
      });
      return { ...current, inventory: inventory.filter(item => item.quantity === null || item.quantity > 0) };
    });
    setCookStep(null); setSelectedRecipe(null); notify("Cooked! Inventory updated using earliest dates first.");
  };

  const addRecipeShortages = (recipe: Recipe) => {
    let added = 0;
    recipe.ingredients.forEach(ingredient => {
      const needed = requiredIngredient(recipe, ingredient);
      const requiredBase = toBase(needed, ingredient.unit);
      const available = inventoryAmount(data.inventory, { ...ingredient, quantity: needed });
      const missingBase = requiredBase.quantity - available;
      if (missingBase > 0) {
        const missing = missingBase / requiredBase.factor;
        addToShopping(ingredient.name, Number(missing.toFixed(2)), ingredient.unit);
        added += 1;
      }
    });
    if (added === 0) notify("Your recorded inventory covers this recipe.");
    else notify(`Added ${added} missing ingredient${added === 1 ? "" : "s"} to your list.`);
  };

  const visibleInventory = data.inventory.filter(item => {
    const matchesText = normalized(item.name).includes(normalized(search));
    const matchesLocation = filterLocation === "All" || item.location === filterLocation;
    const matchesCategory = filterCategory === "All" || (item.category ?? "Other") === filterCategory;
    return matchesText && matchesLocation && matchesCategory;
  });
  const sortedInventory = [...visibleInventory].sort((a, b) => sortInventory === "name"
    ? a.name.localeCompare(b.name)
    : (a.useBy || "9999").localeCompare(b.useBy || "9999"));
  const budgetToday = useSyncExternalStore(subscribeBudgetDate, getBudgetDate, getServerBudgetDate);
  const expensesTotal = currentMonthExpenseTotal(data.expenses, budgetToday);
  const remainingBudget = data.budget - expensesTotal;
  const activeReceiptImport = receiptFingerprint ? data.receiptImports.find(item => item.fingerprint === receiptFingerprint) : undefined;
  const receiptAlreadyImported = Boolean(activeReceiptImport);
  const receiptImportedItems = receiptFingerprint ? data.inventory.filter(item => item.receiptFingerprint === receiptFingerprint) : [];
  const receiptCanRestore = receiptAlreadyImported && !activeReceiptImport?.undoneAt && receiptImportedItems.length === 0;
  const parsedReceiptTotals = parseReceiptTotals(receiptOcrText);
  const receiptReconciliation = reconcileReceiptLines(receiptRows, receiptTotal.trim() && Number.isFinite(Number(receiptTotal)) ? Number(receiptTotal) : null);
  const formatReceiptMoney = (amount: number) => parsedReceiptTotals.currency
    ? new Intl.NumberFormat("en-IN", { style: "currency", currency: parsedReceiptTotals.currency, maximumFractionDigits: 2 }).format(amount)
    : new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(amount);
  const receiptNeedsAttention = receiptRows.filter(row => !row.name.trim()
    || (row.quantity !== null && (!Number.isFinite(row.quantity) || row.quantity <= 0))
    || (row.price !== null && (!Number.isFinite(row.price) || row.price < 0))
    || row.confidence === "low"
    || row.dateKind === "check_package_label" || row.dateKind === "check_storage_conditions");
  const foodKeeperMetadata = getFoodKeeperMetadata();
  const foodKeeperResults = searchFoodKeeperReferences(foodKeeperQuery);
  const formatCurrency = (amount: number) => new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: data.preferences.currency,
    maximumFractionDigits: 2,
  }).format(amount);
  const firstGoal = data.preferences.goals[0];
  const homeFocus = firstGoal === "Reduce food waste" ? { title: "Use what you have", body: "Review your real inventory and reminder dates before shopping.", view: "Kitchen" as View }
    : firstGoal === "Save money on groceries" ? { title: "Keep an eye on spending", body: "Review your budget and the expenses you have actually recorded.", view: "Budget" as View }
      : firstGoal === "Plan meals for my family" ? { title: "Plan for your household", body: `Your meal planner is set up for ${data.preferences.householdSize} serving${data.preferences.householdSize === 1 ? "" : "s"}.`, view: "Planner" as View }
        : firstGoal === "Save cooking time" ? { title: "Find a quicker idea", body: "Explore recipes and review the cooking time when the provider supplies it.", view: "Recipes" as View }
          : firstGoal ? { title: "Discover a recipe", body: "Explore recipes that fit your kitchen and review ingredients before cooking.", view: "Recipes" as View } : null;
  const showAuth = (!authenticated && !localSession) || recoverySession;
    if (showSplash) {
    return (
      <motion.div
        initial={{ y: 0, opacity: 1 }}
        animate={{
          y: ["0%", "0%", "-100%"],
          opacity: [1, 1, 0]
        }}
        transition={{
          duration: 2.5,
          times: [0, 0.78, 1],
          ease: "easeInOut"
        }}
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 99999,
          background: "#F5F6EE",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          textAlign: "center",
          padding: "24px",
          color: "#203D30"
        }}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.8, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.8 }}
        >
          <Image
            src="/icon-192.png"
            alt="Savora"
            width={100}
            height={100}
            priority
            style={{ borderRadius: "26px" }}
          />
        </motion.div>

        <motion.h1
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3, duration: 0.6 }}
          style={{
            fontSize: "clamp(36px, 9vw, 54px)",
            fontWeight: 700,
            letterSpacing: "0.12em",
            marginTop: "24px"
          }}
        >
          SAVORA
        </motion.h1>

        <motion.div
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.7, duration: 0.6 }}
        >
          <p style={{
            fontSize: "20px",
            fontWeight: 500,
            marginTop: "12px"
          }}>
            Waste less. Save more.
          </p>

          <p style={{
            fontSize: "15px",
            marginTop: "8px",
            color: "#758577"
          }}>
            Make every ingredient count.
          </p>
        </motion.div>
      </motion.div>
    );
  }

  if (!authReady || !preferencesReady) return <div className="loading-screen" role="status">Preparing your Savora account…</div>;

  if (showAuth) {
    return (
      <div className="auth-page">
        <div className="auth-brand"><span className="logo"><span>S</span></span><b>SAVORA</b></div>
        <main className="auth-card">
          <div className="auth-art"><div className="art-leaf"><Leaf size={32}/></div><p>Waste less.<br/><em>Save more.</em></p><span>Make every ingredient count.</span></div>
          <div className="auth-form-wrap">
            <p className="eyebrow">{authMode === "create-account" ? "GET STARTED" : authMode === "reset" ? "ACCOUNT RECOVERY" : "WELCOME BACK"}</p>
            <h1>{authMode === "create-account" ? "Create your account" : authMode === "reset" ? "Reset password" : "Sign in to Savora"}</h1>
            <p className="auth-description">{authMode === "create-account" ? "Set up your kitchen and build better everyday habits." : authMode === "reset" ? recoverySession ? "Choose a new password for your account." : "We’ll send a reset link if the account exists." : "Your kitchen, your plan, all in one place."}</p>
            <form onSubmit={submitAuth}>
              {authMode === "create-account" && <label>Full name<input autoComplete="name" value={displayName} onChange={event => setDisplayName(event.target.value)} required minLength={2} maxLength={120} placeholder="Full name"/></label>}
              {!(authMode === "reset" && recoverySession) && <label>Email address<input type="email" autoComplete="email" value={authEmail} onChange={event => setAuthEmail(event.target.value)} required placeholder="you@example.com"/></label>}
              {(authMode !== "reset" || recoverySession) && <label>Password<span className="password-field"><input type={passwordVisible ? "text" : "password"} autoComplete={authMode === "sign-in" ? "current-password" : "new-password"} value={authPassword} onChange={event => setAuthPassword(event.target.value)} required minLength={8} placeholder="At least 8 characters"/><button type="button" aria-label={passwordVisible ? "Hide password" : "Show password"} onClick={() => setPasswordVisible(value => !value)}>{passwordVisible ? <EyeOff size={17}/> : <Eye size={17}/>}</button></span></label>}
              {authMode === "create-account" && <label>Confirm password<span className="password-field"><input type={confirmPasswordVisible ? "text" : "password"} autoComplete="new-password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} required minLength={8} placeholder="Enter password again"/><button type="button" aria-label={confirmPasswordVisible ? "Hide confirmation" : "Show confirmation"} onClick={() => setConfirmPasswordVisible(value => !value)}>{confirmPasswordVisible ? <EyeOff size={17}/> : <Eye size={17}/>}</button></span></label>}
              <button className="primary-button auth-submit" disabled={authBusy}>{authBusy ? "Please wait…" : authMode === "create-account" ? "Create account" : authMode === "reset" ? recoverySession ? "Update password" : "Send reset link" : "Sign in"}<ArrowRight size={17}/></button>
            </form>
            {authMessage && <p className="inline-message" role="status">{authMessage}</p>}
            <div className="auth-links">
              {authMode === "sign-in" && <button onClick={() => { setAuthMode("reset"); setAuthMessage(""); }}>Forgot password?</button>}
              <button onClick={() => { setAuthMode(authMode === "create-account" ? "sign-in" : "create-account"); setAuthMessage(""); setConfirmPassword(""); }}>
                {authMode === "create-account" ? "Already have an account? Sign in" : "New to Savora? Create account"}
              </button>
            </div>
            {!cloudAuthConfigured && <div className="cloud-note"><b>Account service is temporarily unavailable.</b><br/>You can continue on this device. Existing account features will work when service is restored.</div>}
            <button className="local-button" onClick={() => { localStorage.setItem("savora-local-session", "yes"); setLocalSession(true); setAuthenticated(false); setUserEmail(""); setUserId(""); setUserName(""); setUserCreatedAt(""); setEmailVerified(false); navigateTo("Today"); }}>Continue on this device <ArrowRight size={16}/></button>
            <small className="local-caption">No example person or groceries are added. Your data stays in this browser.</small>
          </div>
        </main>
      </div>
    );
  }

  const plannerStart = new Date(`${plannerWeekStart || "1970-01-05"}T00:00:00`);
  const plannerDates = Array.from({ length: 7 }, (_, index) => addDays(plannerStart, index));
  const plannerWeekEnd = localDateKey(plannerDates[6]);
  const plannerWeekLabel = `${new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(plannerDates[0])} – ${new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(plannerDates[6])}`;
  const visiblePlannedMeals = data.plannedMeals.filter(meal => meal.date >= plannerWeekStart && meal.date <= plannerWeekEnd);
  const onlineRecipeChoices = [...onlineRecipes, ...groundedRecipes];

  if (loadedFor !== storageKey || themeReadyFor !== storageKey) return <div className="loading-screen" role="status">Loading your kitchen…</div>;
  const needsOnboarding = (authenticated || localSession)
    && (data.preferences.onboardingStatus === "not_started" || (pendingPreferenceDestination === "Today" && preferenceSaving));
  if (view === "Preferences" || needsOnboarding) {
    return <div className={dark ? "app dark" : "app"}>
      <Personalization
        initial={data.preferences}
        currentBudget={data.budget}
        editing={view === "Preferences"}
        saving={preferenceSaving}
        error={preferenceError}
        onDraft={savePreferenceDraft}
        onSave={savePersonalization}
        onSkip={skipOnboarding}
        onCancel={() => navigateTo("Settings")}
      />
      {toast && <div className="toast" role="status"><Check size={15}/>{toast}</div>}
    </div>;
  }

  return (
    <div className={dark ? "app dark" : "app"}>
      <header className="topbar">
        <button className="brand" aria-label="Savora home" onClick={() => navigateTo("Today")}><span className="logo"><span>S</span></span><span>SAVORA</span></button>
        <nav className="desktop-nav" aria-label="Primary navigation">
          {(["Today", "Planner", "Kitchen", "Scan", "Recipes", "Shop"] as View[]).map(item => <button key={item} className={view === item ? "nav-active" : ""} onClick={() => item === "Scan" ? openScan() : navigateTo(item)}>{item}</button>)}
        </nav>
        <div className="header-actions">
          <button className="icon-button" aria-label="Toggle theme" onClick={toggleAppearance}>{dark ? <Sun size={19}/> : <Moon size={19}/>}</button>
          <div className="profile-wrap">
            <button className="profile" aria-label="Profile and account" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}><CircleUserRound size={21}/><ChevronDown size={14}/></button>
            {menuOpen && <div className="profile-menu"><span>{userName || userEmail || "Device-only account"}</span>
              <button onClick={() => {navigateTo("Profile");setMenuOpen(false);}}><UserRound size={15}/> My profile</button>
              <button onClick={() => {openAccountDetails();setMenuOpen(false);}}><ShieldCheck size={15}/> Account details</button>
              <button onClick={() => {navigateTo("Settings");setMenuOpen(false);}}><Settings size={15}/> Settings</button>
              <button onClick={() => {setPreferenceReturnView("Settings");navigateTo("Preferences");setMenuOpen(false);}}><Sparkles size={15}/> My preferences</button>
              <button onClick={() => {setRecipeMode("Saved");navigateTo("Recipes");setMenuOpen(false);}}><BookOpen size={15}/> My recipes</button>
              <button onClick={() => {navigateTo("Planner");setMenuOpen(false);}}><CalendarDays size={15}/> Meal planner</button>
              <button onClick={() => {navigateTo("Budget");setMenuOpen(false);}}><Wallet size={15}/> Budget</button>
              <button onClick={() => {navigateTo("Help");setMenuOpen(false);}}><CircleHelp size={15}/> Help centre</button>
              <button onClick={() => void signOut()}><LogOut size={15}/> {authenticated ? "Sign out" : "Exit local mode"}</button>
            </div>}
          </div>
        </div>
      </header>
      <div className={`local-banner ${authenticated ? `sync-${cloudStatus}` : ""}`}>
        <span><Leaf size={14}/>{authenticated ? cloudStatus === "saved" ? "Saved" : cloudStatus === "syncing" ? "Syncing…" : cloudStatus === "offline" ? "Offline · changes are paused until online" : "Unable to sync" : "Saved on this device · no cloud sync"}</span>
        {authenticated && cloudStatus === "error" && <button onClick={retryCloudLoad}>{hasUnsyncedChanges ? "Reload cloud data" : "Retry sync"}</button>}
        {authenticated && cloudStatus === "offline" && <button onClick={retryCloudLoad}>Retry when online</button>}
      </div>
      {authenticated && cloudStatus === "error" && <div className="sync-conflict" role="alert">{syncConflict ? "This account changed in another session. Reloading will replace unsynced edits with the latest cloud data." : "We could not confirm that your changes were saved. Retry to check your cloud data."}</div>}
      <main className="content">
        <section className="greeting">
          <div><p className="eyebrow">{new Intl.DateTimeFormat("en", { weekday: "long", month: "long", day: "numeric" }).format(new Date()).toUpperCase()}</p><h1>{view === "Today" ? userName ? `Good ${new Date().getHours() < 12 ? "morning" : new Date().getHours() < 18 ? "afternoon" : "evening"}, ${userName}` : "Your kitchen, today" : view === "Planner" ? "Smart meal planner" : view === "Kitchen" ? "Your kitchen" : view === "Recipes" ? "Discover recipes" : view === "Shop" ? "Shopping list" : view === "Budget" ? "Your grocery budget" : view === "Scan" ? "Scan groceries" : view === "Profile" ? "Your profile" : view === "Account" ? "Account details" : view === "Settings" ? "Settings" : view === "Help" ? "Help centre" : view === "About" ? "About Savora" : view === "Privacy" ? "Privacy and data" : view === "Legal" ? "Terms of use" : "Your preferences"}</h1></div>
          {view === "Kitchen" && <button className="add-button" onClick={() => setShowItemForm(true)}><Plus size={18}/> Add grocery</button>}
        </section>

        {view === "Profile" && <section className="profile-page-grid">
          <article className="panel account-identity">
            <div className="profile-avatar" aria-hidden="true">{userName.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase() || <UserRound size={28}/>}</div>
            <div><p className="eyebrow">YOUR SAVORA ACCOUNT</p><h2>{userName || "Name not provided"}</h2><p>{userEmail || "Device-only mode · no email account"}</p>{authenticated && <span className={`verification-chip ${emailVerified ? "verified" : ""}`}>{emailVerified ? "Email verified" : "Email not verified"}</span>}</div>
            {authenticated && userCreatedAt && <small>Account created {new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(userCreatedAt))}</small>}
          </article>
          <article className="panel profile-shortcuts">
            <h3>Make it yours</h3><p>Review your goals and food preferences at any time.</p>
            <button className="soft-button" onClick={() => {setPreferenceReturnView("Profile");navigateTo("Preferences");}}>Edit preferences <ArrowRight size={15}/></button>
            <button className="soft-button" onClick={openAccountDetails}>Account details <ArrowRight size={15}/></button>
            <button className="soft-button" onClick={() => {setRecipeMode("Saved");navigateTo("Recipes");}}>My recipes <ArrowRight size={15}/></button>
            <button className="soft-button" onClick={() => navigateTo("Planner")}>Meal planner <ArrowRight size={15}/></button>
            <button className="soft-button" onClick={() => navigateTo("Settings")}>Settings <Settings size={15}/></button>
            <button className="secondary-button" onClick={() => void signOut()}><LogOut size={15}/> {authenticated ? "Sign out" : "Exit local mode"}</button>
          </article>
        </section>}

        {view === "Account" && <section className="settings-stack">
          <article className="panel settings-card">
            <div className="panel-heading"><div><p className="eyebrow">PROFILE</p><h3>Account details</h3></div><UserRound size={20}/></div>
            {authenticated ? <form className="account-form" onSubmit={saveProfile}>
              <label>Full name<input autoComplete="name" minLength={2} maxLength={120} required value={profileNameDraft} onChange={event => setProfileNameDraft(event.target.value)} placeholder="Your name"/></label>
              <label>Email address<input value={userEmail} readOnly aria-describedby="email-status"/></label>
              <small id="email-status">{emailVerified ? "This address is verified." : "This address is not verified yet."}</small>
              <button className="save-button" disabled={accountBusy}>Save name</button>
            </form> : <p className="settings-note">Device-only mode does not have an authenticated email account. Your data remains on this device.</p>}
            <form className="account-form" onSubmit={saveContactDetails}>
              <label>Phone number (optional)<input autoComplete="tel" type="tel" maxLength={40} value={phoneDraft} onChange={event => setPhoneDraft(event.target.value)}/></label>
              <label>Country (optional)<input autoComplete="country-name" maxLength={100} value={countryDraft} onChange={event => setCountryDraft(event.target.value)}/></label>
              <button className="secondary-button">Save contact details</button>
              <p className="settings-note">A profile photo upload is not configured. Savora uses your initials instead.</p>
            </form>
          </article>
          {authenticated && <article className="panel settings-card">
            <div className="panel-heading"><div><p className="eyebrow">PASSWORD & SECURITY</p><h3>Change password</h3></div><ShieldCheck size={20}/></div>
            <form className="account-form" onSubmit={changePassword}>
              <label>Current password<input type="password" autoComplete="current-password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} required/></label>
              <label>New password<input type="password" autoComplete="new-password" minLength={8} value={newPassword} onChange={event => setNewPassword(event.target.value)} required/></label>
              <button className="save-button" disabled={accountBusy}>Verify and update password</button>
            </form>
            <form className="account-form" onSubmit={requestEmailChange}>
              <h4>Email management</h4><p className="settings-note">Supabase sends verification before a new email address takes effect.</p>
              <label>New email<input type="email" autoComplete="email" value={emailDraft} onChange={event => setEmailDraft(event.target.value)} required placeholder="New email address"/></label>
              <button className="secondary-button" disabled={accountBusy}>Request email change</button>
            </form>
            <button className="text-action" type="button" disabled={accountBusy} onClick={() => void requestPasswordReset()}>Send a password reset link</button>
          </article>}
          {accountMessage && <p className="inline-message" role="status">{accountMessage}</p>}
          <button className="text-action" type="button" onClick={() => navigateTo("Settings")}><ArrowLeft size={15}/> Back to Settings</button>
        </section>}

        {view === "Settings" && <section className="settings-stack">
          <article className="panel settings-card"><p className="eyebrow">ACCOUNT</p><h3>Account & privacy</h3>
            <div className="settings-links">
              <button onClick={openAccountDetails}><UserRound size={17}/><span><b>Account details</b><small>Name, email, password and contact details</small></span><ArrowRight size={16}/></button>
              <button onClick={() => navigateTo("Privacy")}><ShieldCheck size={17}/><span><b>Privacy and data</b><small>Understand, export and manage your information</small></span><ArrowRight size={16}/></button>
              <button onClick={() => {setPreferenceReturnView("Settings");navigateTo("Preferences");}}><Sparkles size={17}/><span><b>My goals and food preferences</b><small>Diet, allergies, cuisines, household and cooking</small></span><ArrowRight size={16}/></button>
              <button onClick={() => navigateTo("Budget")}><Wallet size={17}/><span><b>Grocery budget</b><small>Review your actual budget and recorded expenses</small></span><ArrowRight size={16}/></button>
            </div>
          </article>
          <article className="panel settings-card"><p className="eyebrow">APP PREFERENCES</p><h3>Appearance and regional settings</h3>
            <div className="settings-preference-grid">
              <label>Appearance<select value={data.preferences.appearance} onChange={event => {const appearance = event.target.value as UserPreferences["appearance"];setData(current => ({...current, preferences: {...current.preferences, appearance, updatedAt: new Date().toISOString()}}));}}><option value="system">Follow system</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
              <label>Language<select value="en" disabled><option value="en">English</option></select><small>Tamil translation is unavailable.</small></label>
              <label>Currency<select value={data.preferences.currency} onChange={event => setData(current => ({...current, preferences: {...current.preferences, currency: event.target.value, updatedAt: new Date().toISOString()}}))}>{["INR","USD","EUR","GBP","CAD","AUD"].map(item => <option key={item}>{item}</option>)}</select></label>
              <label>Measurements<select value="metric" disabled><option value="metric">Metric</option></select></label>
            </div>
            <h4>Notifications</h4>            <p className="settings-note">{data.preferences.reminderPreferences.length ? `Saved reminder preferences: ${data.preferences.reminderPreferences.join(", ")}.` : "No optional reminders selected."}</p>
<SavoraPushNotifications supabase={supabase}/>
            <p className="settings-note">Currency changes the displayed currency label; it does not convert or revalue historical budgets and expenses.</p>
            <button className="text-action" type="button" onClick={() => {setPreferenceReturnView("Settings");navigateTo("Preferences");}}>Edit reminders and other preferences</button>
          </article>
          <article className="panel settings-card"><p className="eyebrow">SUPPORT</p><h3>Help and information</h3>
            <div className="settings-links">
              <button onClick={() => navigateTo("Help")}><CircleHelp size={17}/><span><b>Help centre & FAQs</b><small>Guidance for features currently in Savora</small></span><ArrowRight size={16}/></button>
              <button onClick={() => navigateTo("About")}><Info size={17}/><span><b>About Savora</b><small>Purpose, version and provider acknowledgements</small></span><ArrowRight size={16}/></button>
              <button onClick={() => navigateTo("Legal")}><BookOpen size={17}/><span><b>Terms of use</b><small>Legal terms have not been supplied for this project</small></span><ArrowRight size={16}/></button>
              <button onClick={() => navigateTo("Privacy")}><ShieldCheck size={17}/><span><b>Privacy information</b><small>How account, kitchen and AI data are handled</small></span><ArrowRight size={16}/></button>
              <button onClick={() => void copyFeedbackTemplate()}><Send size={17}/><span><b>Feedback</b><small>Copy a feedback template; no support inbox is configured</small></span><ArrowRight size={16}/></button>
            </div>
          </article>
          <article className="panel settings-card"><p className="eyebrow">ACCOUNT ACTIONS</p><h3>Your data and account</h3>
            <button className="secondary-button" type="button" onClick={exportUserData}><Download size={16}/> Download my data (JSON)</button>
            <button className="secondary-button" type="button" onClick={() => void signOut()}><LogOut size={16}/> {authenticated ? "Sign out" : "Exit local mode"}</button>
            <button
  className="danger-button"
  type="button"
  disabled={!authenticated || accountBusy}
  onClick={async () => {
    if (!supabase || !authenticated) return;

    const confirmation = window.prompt(
      "Permanently delete your Savora account and cloud data? Type DELETE to confirm."
    );

    if (confirmation !== "DELETE") return;

    setAccountBusy(true);

    try {
      const { data: sessionData } =
        await supabase.auth.getSession();

      const token = sessionData.session?.access_token;

      if (!token) {
        throw new Error("Please sign in again.");
      }

      const response = await fetch("/api/account/delete", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ confirmation })
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Deletion failed.");
      }

      localStorage.removeItem(chatStorageKey);
      localStorage.removeItem(aiConsentKey);
      localStorage.removeItem("savora-local-session");

      await supabase.auth.signOut({ scope: "local" });

      window.alert("Your Savora account has been deleted.");
      window.location.replace("/");

    } catch (error) {
      window.alert(
        error instanceof Error
          ? error.message
          : "Account deletion failed."
      );
    } finally {
      setAccountBusy(false);
    }
  }}
>
  {accountBusy ? "Please wait..." : "Delete account"}
</button>

<p className="settings-note">
  Permanently delete your account and associated cloud data.
  This action cannot be undone.
  Download your data before deleting your account.
</p>
          </article>
        </section>}

        {view === "Privacy" && <section className="settings-stack">
          <article className="panel settings-card"><p className="eyebrow">YOUR DATA</p><h3>Privacy and data</h3>
            <p className="settings-note">Savora stores account details and the kitchen information you enter, including inventory, saved recipes, meal plans, shopping records, budget/expenses, and preferences. Cloud account data is stored in a per-user Supabase record protected by row-level policies; device-only data stays in this browser and does not sync.</p>
            <p className="settings-note">When you explicitly use AI features after accepting the in-app notice, relevant request context and selected images may be sent to Google Gemini. Savora does not automatically send survey answers to external AI providers. Ask Savora chat history remains in this browser.</p>
            <p className="settings-note">Allergy details are optional and sensitive. You can edit or remove them in My Preferences. AI recipe suggestions and ingredient data are not guaranteed safe; verify labels and cross-contact risk.</p>
            <button className="save-button" type="button" onClick={exportUserData}><Download size={16}/> Download my data (JSON)</button>
            <button className="text-action" type="button" onClick={() => {setPreferenceReturnView("Privacy");navigateTo("Preferences");}}>Manage or remove optional preferences <ArrowRight size={15}/></button>
            <p className="settings-note">Account deletion is not available in this build because no secure server-side deletion endpoint is configured. This page describes current product behavior; it is not a legally reviewed privacy policy.</p>
          </article>
          <button className="text-action" type="button" onClick={() => navigateTo("Settings")}><ArrowLeft size={15}/> Back to Settings</button>
        </section>}

        {view === "Legal" && <section className="panel settings-card"><p className="eyebrow">LEGAL INFORMATION</p><h3>Terms of use</h3><p className="settings-note">Project-owner-approved Terms of Use have not been supplied. Savora is not presenting placeholder legal language as reviewed or legally approved. Add owner-approved terms and privacy disclosures before public release.</p><button className="text-action" type="button" onClick={() => navigateTo("About")}><Info size={15}/> About Savora</button></section>}

        {view === "Help" && <section className="settings-stack">
          <article className="panel settings-card"><p className="eyebrow">HELP CENTRE</p><h3>Everyday help</h3>
            <div className="help-list">
              <details><summary>How do I add groceries?</summary><p>Open Kitchen, choose Add grocery, enter the real item, quantity, storage place and any reminder date, then save. New accounts start empty.</p></details>
              <details><summary>How do I scan a barcode or receipt?</summary><p>Open Scan. Barcode lookup uses Open Food Facts where a product is available. Receipt image OCR produces candidate rows for review; check every line and amount before saving.</p></details>
              <details><summary>How do I search or save recipes?</summary><p>Open Recipes and search online providers. Published results show their source; AI-generated recipes are labeled separately. Use the save/favourite controls on a recipe card.</p></details>
              <details><summary>How do I plan meals?</summary><p>Open Planner to add personal meals or choose available saved/online recipes. AI meal plans are previews and are not added until you confirm them.</p></details>
              <details><summary>How does the grocery budget work?</summary><p>Set a budget in Budget. Spending reflects expenses you record; Savora does not invent prices or guaranteed savings.</p></details>
              <details><summary>How do I change food preferences or allergies?</summary><p>Open your profile menu, choose Settings, then My goals and food preferences. Allergies are optional; review product labels and cross-contact because suggestions are not guaranteed safe.</p></details>
              <details><summary>How do I change my password or account data?</summary><p>Use Settings → Account details for password and email management. Use Privacy and data to download a JSON export. You can permanently delete your account from Settings.</p></details>
              <details><summary>What does cloud synchronization mean?</summary><p>Authenticated accounts sync to the configured Supabase project. Device-only mode stays in this browser. Check the sync status banner; an error means changes are not confirmed as saved.</p></details>
            </div>
          </article>
          <button className="text-action" type="button" onClick={() => void copyFeedbackTemplate()}><Send size={15}/> Copy feedback template</button>
        </section>}

        {view === "About" && <section className="panel settings-card about-card">
          <div className="about-brand"><span className="logo"><span>S</span></span><b>SAVORA</b></div>
          <h2>Waste less. Save more.<br/>Make every ingredient count.</h2>
          <p>Savora helps people keep track of their real kitchen inventory, discover recipes, plan meals and manage grocery spending.</p>
          <p className="settings-note">Version 0.1.0 · Web application</p>
          <h3>Provider acknowledgements</h3><p className="settings-note">Recipe discovery may use TheMealDB and optional Spoonacular. Product lookup may use Open Food Facts. Authentication and cloud persistence use Supabase. Optional AI features use Google Gemini.</p>
          <div className="settings-links"><button onClick={() => navigateTo("Legal")}><BookOpen size={17}/><span><b>Terms of Use</b><small>Owner-approved terms are not yet configured</small></span><ArrowRight size={16}/></button><button onClick={() => navigateTo("Privacy")}><ShieldCheck size={17}/><span><b>Privacy information</b><small>Current data handling and export options</small></span><ArrowRight size={16}/></button><button onClick={() => void copyFeedbackTemplate()}><Send size={17}/><span><b>Feedback</b><small>Copy a template; no support email is configured</small></span><ArrowRight size={16}/></button></div>
          <p className="settings-note">No company address or support contact has been provided. Please configure owner contact and legally reviewed terms/privacy documents before public release.</p>
        </section>}

        {view === "Today" && (
          <>
            <section className="hero">
              <div className="hero-copy"><div className="hero-tag"><Leaf size={14}/> YOUR KITCHEN, YOUR WAY</div><h2>Make room for<br/><em>something delicious.</em></h2>
                <p>{data.inventory.length ? `You have ${data.inventory.length} item${data.inventory.length === 1 ? "" : "s"} in your kitchen. Find a recipe that uses what you already own.` : "Start with what’s in your kitchen. Add your groceries to get recipes and reminders that fit your real life."}</p>
                <button onClick={() => navigateTo(data.inventory.length ? "Recipes" : "Kitchen")}>{data.inventory.length ? "Find a recipe" : "Add your first grocery"} <ArrowRight size={17}/></button>
              </div>
              <div className="hero-image"><Image src="https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=900&q=85" alt="Fresh ingredients arranged for everyday cooking" width={900} height={600} priority unoptimized/><div className="floating-note"><span><Leaf size={18}/></span><div><small>Start simple</small><strong>Your kitchen, your data</strong></div></div></div>
            </section>
            {homeFocus && <section className="preference-nudge"><div><p className="eyebrow">BASED ON YOUR GOALS</p><h3>{homeFocus.title}</h3><p>{homeFocus.body}</p></div><button className="soft-button" onClick={() => navigateTo(homeFocus.view)}>Open feature <ArrowRight size={15}/></button><button className="preference-edit-link" aria-label="Edit personalization goals" onClick={() => {setPreferenceReturnView("Today");navigateTo("Preferences");}}>Edit goals</button></section>}
            <div className="dashboard-grid">
              <section className="panel stock-panel">
                <div className="panel-heading"><div><p className="eyebrow">YOUR INVENTORY</p><h3>Use me first</h3></div><button onClick={() => navigateTo("Kitchen")}>Kitchen <ArrowRight size={15}/></button></div>
                {data.inventory.length ? <div className="stock-list">{[...data.inventory].sort((a,b) => (a.useBy || "9999").localeCompare(b.useBy || "9999")).slice(0,4).map(item => <InventoryRow key={item.id} item={item} onEdit={() => editInventoryItem(item)} onConsume={() => setData(current => ({...current, inventory: current.inventory.flatMap(row => row.id !== item.id ? [row] : row.quantity === null ? [row] : row.quantity <= 1 ? [] : [{...row, quantity: row.quantity - 1}])}))} onRemove={() => setData(current => ({...current, inventory: current.inventory.filter(row => row.id !== item.id)}))}/>)}</div> : <EmptyState title="Nothing in your kitchen yet" body="Add the groceries you already have. This list starts empty on purpose." action="Add groceries" onClick={() => { navigateTo("Kitchen"); setShowItemForm(true); }}/>}
              </section>
              <section className="panel meal-panel"><div className="panel-heading"><div><p className="eyebrow">YOUR NEXT STEP</p><h3>Cook with what you have</h3></div><CookingPot size={20}/></div><p className="panel-copy">Recipe matches use your recorded ingredient quantities. No stock is assumed.</p><div className="home-actions"><button className="soft-button" onClick={() => navigateTo("Recipes")}>Browse recipes <ArrowRight size={15}/></button><button className="soft-button" onClick={() => navigateTo("Planner")}><CalendarDays size={15}/> Plan your week</button></div></section>
              <section className="panel budget-panel"><div className="budget-top"><div><p className="eyebrow">MONTHLY GROCERY BUDGET</p><h3>{data.budget ? formatCurrency(remainingBudget) : "Not set"} <small>{data.budget ? "remaining" : ""}</small></h3></div><Wallet size={20}/></div>{data.budget ? <><div className="progress"><span style={{width: `${Math.min(100, Math.max(0, expensesTotal / data.budget * 100))}%`}}/></div><div className="budget-meta"><span>{formatCurrency(expensesTotal)} this month</span><span>of {formatCurrency(data.budget)}</span></div></> : <button className="soft-button" onClick={() => navigateTo("Budget")}>Set a budget <ArrowRight size={15}/></button>}</section>
            </div>
          </>
        )}

        {view === "Planner" && <section className="planner-view">
          <section className="panel planner-intro">
            <div className="planner-toolbar">
              <button className="secondary-button" type="button" aria-label="Previous week" onClick={() => setPlannerWeekStart(localDateKey(addDays(plannerStart, -7)))}><ArrowRight className="planner-prev" size={16}/> Previous</button>
              <div><p className="eyebrow">MONDAY – SUNDAY</p><h3>{plannerWeekLabel}</h3>{plannerDates.some(date => localDateKey(date) === localDateKey(new Date())) && <span className="today-indicator">This week includes today</span>}</div>
              <button className="secondary-button" type="button" aria-label="Next week" onClick={() => setPlannerWeekStart(localDateKey(addDays(plannerStart, 7)))}>Next <ArrowRight size={16}/></button>
            </div>
            <div className="planner-toolbar-actions">
              <button className="add-button" type="button" onClick={() => {setPlannerDate(localDateKey(new Date()));setPlannerEditingId(null);setPlannerFormOpen(true);}}><Plus size={16}/> Add meal</button>
              <button className="secondary-button" type="button" onClick={addPlannerMealsToShopping}><ShoppingBasket size={16}/> Generate shopping list</button>
            </div>
            <p className="safety-note">Plans are saved with your Savora account when signed in. AI suggestions are not verified recipes or allergy-safety guarantees. Review all ingredients and package labels before cooking.</p>
          </section>

          <section className="panel planner-ai-panel">
            <div className="planner-ai-heading"><div><p className="eyebrow">PLAN AROUND YOUR REAL KITCHEN</p><h3>Meal planning preferences</h3><p>AI planning uses recorded inventory, shopping, budget and saved preferences. A generated plan is only saved after you review and confirm it.</p></div><Sparkles size={20}/></div>
            <form className="planner-settings" onSubmit={event => {
              event.preventDefault();
              const household = Number(plannerHouseholdSize);
              if (!Number.isInteger(household) || household < 1 || household > 12) {
                notify("Household size must be from 1 to 12.");
                return;
              }
              setData(current => ({...current, dietaryPreferences: plannerPreferences.trim(), allergies: plannerAllergiesDraft.trim(), householdSize: household}));
              setDietaryPreferencesDraft(plannerPreferences.trim());
              notify("Meal planning preferences saved.");
            }}>
              <label>Household size<input type="number" min="1" max="12" value={plannerHouseholdSize} onChange={event => setPlannerHouseholdSize(event.target.value)} required/></label>
              <label>Dietary preferences<textarea maxLength={500} value={plannerPreferences} onChange={event => setPlannerPreferences(event.target.value)} placeholder="Cuisine, diet pattern, foods to avoid"/></label>
              <label>Allergies, comma-separated<textarea maxLength={500} value={plannerAllergiesDraft} onChange={event => setPlannerAllergiesDraft(event.target.value)} placeholder="Enter declared allergens (for example: peanuts, milk)"/></label>
              <button className="soft-button" type="submit">Save preferences</button>
            </form>
            <div className="planner-generation-controls">
              <label>Days<select value={plannerDays} onChange={event => setPlannerDays(event.target.value)}>{Array.from({length:7},(_,i)=><option key={i+1} value={i+1}>{i+1} day{i ? "s" : ""}</option>)}</select></label>
              <fieldset><legend>Meals to plan</legend>{mealCategories.map(category => <label key={category}><input type="checkbox" checked={plannerMealCategories.includes(category)} onChange={event => setPlannerMealCategories(current => event.target.checked ? [...current, category] : current.filter(item => item !== category))}/>{category}</label>)}</fieldset>
              <button className="save-button" type="button" disabled={weeklyPlanBusy || !authenticated || !plannerMealCategories.length} onClick={() => void createWeeklyPlan()}>{weeklyPlanBusy ? <><LoaderCircle className="spin" size={15}/> Planning…</> : <><CalendarDays size={16}/> Generate meal plan</>}</button>
            </div>
            {!authenticated && <p className="recipe-filter-warning">Sign in to generate plans with your cloud kitchen data. You can still add and save meals on this device.</p>}
            {!aiDataConsent && <p className="safety-note">Accept the Savora AI data-use notice in the chatbot before sending kitchen data to Gemini.</p>}
            {weeklyPlanError && <p className="recipe-filter-warning" role="alert">{weeklyPlanError}</p>}
            {weeklyPlan && <div className="weekly-plan-results">
              <div className="weekly-plan-result-heading"><p className="provider-attribution">AI-generated suggestions · not published recipes. Declared allergens are checked against ingredient names, but this cannot guarantee ingredient or cross-contact safety.</p><div className="planner-preview-actions"><button className="secondary-button" type="button" onClick={() => setWeeklyPlan(null)}>Discard preview</button><button className="save-button" type="button" onClick={saveWeeklyPlan}>Review and add to calendar</button></div></div>
              <div className="weekly-plan-days">{weeklyPlan.days.map(day => <section className="weekly-plan-day" key={day.date}><h4>{day.day} · {day.date}</h4>{day.meals.map((meal, index) => <details className="weekly-plan-meal" key={`${day.date}-${meal.category}-${meal.title}-${index}`}><summary><span>{meal.category}: {meal.title}</span><small>{meal.cookingMinutes} min · {meal.servings} servings</small></summary><h5>Ingredients</h5><ul className="ingredient-list">{meal.ingredients.map((ingredient, ingredientIndex) => <li key={`${ingredient.name}-${ingredientIndex}`}><span>{ingredient.name}</span><small>{ingredient.amount}</small></li>)}</ul><h5>Instructions</h5><ol className="method-list">{meal.instructions.map((step, stepIndex) => <li key={stepIndex}>{step}</li>)}</ol><button className="secondary-button" type="button" onClick={() => editWeeklyPlanMeal(day,meal)}>Edit or replace this suggestion</button></details>)}</section>)}</div>
            </div>}
          </section>

          {plannerFormOpen && <section className="panel planner-form-panel">
            <div className="panel-heading"><div><p className="eyebrow">{plannerEditingId ? "EDIT YOUR PLAN" : "ADD TO YOUR CALENDAR"}</p><h3>{plannerEditingId ? "Edit planned meal" : "Add a meal"}</h3></div><button className="icon-button" type="button" aria-label="Close meal form" onClick={() => {setPlannerFormOpen(false);resetPlannerForm();}}><X size={18}/></button></div>
            <form className="planner-meal-form" onSubmit={savePlannedMeal}>
              <label>Date<input type="date" value={plannerDate} onChange={event => setPlannerDate(event.target.value)} required/></label>
              <label>Meal<select value={plannerCategory} onChange={event => setPlannerCategory(event.target.value as MealCategory)}>{mealCategories.map(category=><option key={category}>{category}</option>)}</select></label>
              <label className="planner-source-select">Choose a saved recipe or current online result
                <select value={plannerRecipeSource} onChange={event => populatePlannerRecipe(event.target.value)}>
                  <option value="">Enter a personal meal</option>
                  <optgroup label="My Recipes">{savedRecipes.map(recipe=><option key={`saved|${recipe.id}`} value={`saved|${recipe.id}`}>{recipe.title}</option>)}</optgroup>
                  <optgroup label="Online search results">{onlineRecipeChoices.map(recipe=><option key={`online|${recipe.provider}:${recipe.id}`} value={`online|${recipe.provider}:${recipe.id}`}>{recipe.name}</option>)}</optgroup>
                </select>
                {!onlineRecipeChoices.length && <button className="text-action" type="button" onClick={() => navigateTo("Recipes")}>Search online recipes first</button>}
              </label>
              <label>Meal name<input maxLength={160} value={plannerTitle} onChange={event => setPlannerTitle(event.target.value)} required placeholder="Recipe or personal meal name"/></label>
              <label>Servings<input type="number" min="1" max="30" value={plannerServings} onChange={event => setPlannerServings(event.target.value)} required/></label>
              <label>Cooking time (minutes)<input type="number" min="1" max="1440" value={plannerCookingMinutes} onChange={event => setPlannerCookingMinutes(event.target.value)} required/></label>
              <label className="planner-wide">Ingredients, one per line; optionally use “amount | ingredient”<textarea value={plannerIngredients} onChange={event => setPlannerIngredients(event.target.value)} required placeholder={"1 cup | rice\n2 | tomatoes"}/></label>
              <label className="planner-wide">Cooking instructions, one step per line<textarea value={plannerInstructions} onChange={event => setPlannerInstructions(event.target.value)} required placeholder="Add the steps you want to follow"/></label>
              <div className="planner-form-actions"><button className="secondary-button" type="button" onClick={() => {setPlannerFormOpen(false);resetPlannerForm();}}>Cancel</button><button className="save-button" type="submit">{plannerEditingId ? "Save changes" : "Add meal"}</button></div>
            </form>
          </section>}

          <section className="planner-calendar">
            {plannerDates.map(date => {
              const dateKey = localDateKey(date);
              const dayMeals = visiblePlannedMeals.filter(meal => meal.date === dateKey);
              const isToday = dateKey === localDateKey(new Date());
              return <article className={`panel planner-day ${isToday ? "planner-today" : ""}`} key={dateKey}>
                <div className="planner-day-heading"><div><p className="eyebrow">{new Intl.DateTimeFormat("en", {weekday:"long"}).format(date)}{isToday ? " · TODAY" : ""}</p><h3>{new Intl.DateTimeFormat("en", {month:"short",day:"numeric"}).format(date)}</h3></div><button className="icon-button" type="button" aria-label={`Add meal on ${dateKey}`} onClick={() => {setPlannerDate(dateKey);resetPlannerForm();setPlannerFormOpen(true);}}><Plus size={18}/></button></div>
                {mealCategories.map(category => {
                  const meals = dayMeals.filter(meal => meal.category === category);
                  return <div className="planner-category" key={category}><div className="planner-category-heading"><h4>{category}</h4>{!meals.length && <button className="text-action" type="button" onClick={() => {setPlannerDate(dateKey);setPlannerCategory(category);resetPlannerForm();setPlannerFormOpen(true);}}>Add</button>}</div>
                    {meals.map(meal => <div className="planner-meal-card" key={meal.id}>
                      <div className="planner-meal-title"><strong>{meal.recipe.title}</strong><span>{meal.recipe.servings ?? "—"} servings · {meal.recipe.cookingMinutes ?? "—"} min · {meal.recipe.provider}</span></div>
                      <details><summary>Ingredients and instructions</summary><ul className="ingredient-list">{meal.recipe.ingredients.map((ingredient,index)=><li key={`${meal.id}-ingredient-${index}`}><span>{ingredient.name}</span><small>{ingredient.amount || "Amount not provided"}</small></li>)}</ul><ol className="method-list">{meal.recipe.instructions.map((step,index)=><li key={`${meal.id}-step-${index}`}>{step}</li>)}</ol></details>
                      <div className="planner-meal-actions"><button type="button" onClick={() => editPlannedMeal(meal)}><Edit3 size={14}/> Edit or move</button><button type="button" onClick={() => repeatPlannedMeal(meal)}><Copy size={14}/> Repeat next week</button><button type="button" onClick={() => {setChatCook({recipe:meal.recipe,step:0});setChatOpen(true);}}><CookingPot size={14}/> Start cooking</button><button type="button" onClick={() => removePlannedMeal(meal)}><Trash2 size={14}/> Delete</button></div>
                    </div>)}
                  </div>;
                })}
              </article>;
            })}
          </section>
          {!visiblePlannedMeals.length && <div className="empty-state recipe-empty"><div className="empty-icon"><CalendarDays size={20}/></div><h4>No meals planned for this week</h4><p>Add a personal meal, choose from your recipes, or create an AI preview. New accounts start with an empty calendar.</p><button className="soft-button" type="button" onClick={() => {setPlannerDate(localDateKey(new Date()));resetPlannerForm();setPlannerFormOpen(true);}}>Add your first meal</button></div>}
        </section>}

        {view === "Kitchen" && <section className="panel full-panel">
          <div className="inventory-toolbar"><div><p className="eyebrow">FRIDGE · FREEZER · PANTRY</p><h3>{data.inventory.length} {data.inventory.length === 1 ? "item" : "items"}</h3></div><div className="toolbar-actions"><label className="searchbox"><Search size={16}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search groceries"/></label><select value={filterLocation} onChange={event => setFilterLocation(event.target.value)} aria-label="Filter by storage"><option value="All">All locations</option><option>Fridge</option><option>Freezer</option><option>Pantry</option><option>Room temperature</option></select><select value={filterCategory} onChange={event => setFilterCategory(event.target.value)} aria-label="Filter by category"><option value="All">All categories</option>{["Produce","Dairy","Grains","Protein","Bakery","Frozen","Pantry","Other"].map(option=><option key={option}>{option}</option>)}</select><select value={sortInventory} onChange={event => setSortInventory(event.target.value)} aria-label="Sort groceries"><option value="expiry">Sort: reminder date</option><option value="name">Sort: name</option></select><button className="add-button" onClick={() => {setEditingItemId(null);setShowItemForm(true);}}><Plus size={17}/> Add item</button></div></div>
          {sortedInventory.length ? <div className="inventory-table">{sortedInventory.map(item => <InventoryRow key={item.id} item={item} onEdit={() => editInventoryItem(item)} onConsume={() => setData(current => ({...current, inventory: current.inventory.flatMap(row => row.id !== item.id ? [row] : row.quantity === null ? [row] : row.quantity <= 1 ? [] : [{...row, quantity: row.quantity - 1}])}))} onRemove={() => setData(current => ({...current, inventory: current.inventory.filter(row => row.id !== item.id)}))}/>)}</div> : <EmptyState title={data.inventory.length ? "No groceries match" : "Your kitchen is empty"} body={data.inventory.length ? "Try another search or storage filter." : "Add each grocery batch with its amount, storage place and date. The app will not fill this with example data."} action="Add groceries" onClick={() => setShowItemForm(true)}/>}
          <p className="safety-note">Estimated dates are reminders, not food-safety guarantees. Follow package instructions and appropriate storage guidance.</p>
        </section>}

        {view === "Recipes" && <section className="recipes-view">
          <div className="recipe-search"><div><p className="eyebrow">SAVORA RECIPE DISCOVERY</p><h3>Find something delicious</h3><p>Explore provider recipes independently, or match the quantities in your kitchen.</p></div></div>
          <section className="panel recipe-ai-tools">
            <form className="dietary-preferences-form" onSubmit={event => {event.preventDefault();setData(current => ({...current,dietaryPreferences:dietaryPreferencesDraft.trim()}));setPlannerPreferences(dietaryPreferencesDraft.trim());notify("Dietary preferences saved.");}}>
              <label><span className="eyebrow">YOUR FOOD PREFERENCES</span><input maxLength={500} value={dietaryPreferencesDraft} onChange={event => setDietaryPreferencesDraft(event.target.value)} placeholder="Allergies, dietary pattern, foods to avoid (optional)"/></label>
              <button className="soft-button" type="submit">Save preferences</button>
            </form>
            <button className="secondary-button planner-link-button" type="button" onClick={() => navigateTo("Planner")}><CalendarDays size={16}/> Open Smart Meal Planner</button>
          </section>
          <div className="recipe-mode-tabs" role="tablist" aria-label="Recipe discovery mode">
            <button type="button" role="tab" aria-selected={recipeMode === "Explore"} className={recipeMode === "Explore" ? "active" : ""} onClick={() => {resetOnlineSearch();setRecipeMode("Explore");}}>Explore online recipes</button>
            <button type="button" role="tab" aria-selected={recipeMode === "Kitchen"} className={recipeMode === "Kitchen" ? "active" : ""} onClick={() => {resetOnlineSearch();setIngredientName("");setRecipeMode("Kitchen");}}>Cook with my ingredients</button>
            <button type="button" role="tab" aria-selected={recipeMode === "Saved"} className={recipeMode === "Saved" ? "active" : ""} onClick={() => setRecipeMode("Saved")}>My Recipes {savedRecipes.length ? `(${savedRecipes.length})` : ""}</button>
          </div>
          {recipeMode === "Explore" ? <>
            <div className="recipe-discovery-controls">
              <form className="searchbox" onSubmit={event => {event.preventDefault();resetOnlineSearch();setRecipeRetry(value => value + 1);}}>
                <Search size={16}/><input value={ingredientName} onChange={event => {resetOnlineSearch();setIngredientName(event.target.value);}} aria-label="Search online recipes" placeholder={recipeSearchMode === "name" ? "Search any recipe, dish or cuisine" : "Enter ingredients separated by commas"}/>
                <button className="recipe-search-submit" type="submit" aria-label="Search recipes"><ArrowRight size={16}/></button>
              </form>
              <select value={recipeSearchMode} onChange={event => {resetOnlineSearch();setRecipeSearchMode(event.target.value as "name" | "ingredient");}} aria-label="Recipe search type">
                <option value="name">Recipe name</option><option value="ingredient">Ingredients</option>
              </select>
              <select value={recipeCuisine} onChange={event => {resetOnlineSearch();setRecipeCuisine(event.target.value);}} aria-label="Filter by cuisine">
                <option value="">All cuisines</option>{recipeFilterOptions.cuisines.map(value => <option key={value}>{value}</option>)}
              </select>
              <select value={recipeCategory} onChange={event => {resetOnlineSearch();setRecipeCategory(event.target.value);}} aria-label="Filter by category">
                <option value="">All categories</option>{recipeFilterOptions.categories.map(value => <option key={value}>{value}</option>)}
              </select>
            </div>
            <p className="provider-attribution">Online results may come from <a href="https://www.themealdb.com/" target="_blank" rel="noreferrer">TheMealDB <ExternalLink size={12}/></a> and, when configured, <a href="https://spoonacular.com/food-api" target="_blank" rel="noreferrer">Spoonacular <ExternalLink size={12}/></a>. Results and available details depend on each source.</p>
            <div className="grounded-search-control"><button className="soft-button" type="button" disabled={!ingredientName.trim() || groundedSearchBusy || !authenticated} onClick={() => void searchGroundedRecipes()}>{groundedSearchBusy ? <><LoaderCircle className="spin" size={15}/> Searching Google…</> : <><Search size={15}/> Search published recipes with Google grounding</>}</button><span>Grounded results are shown only when Google provides a verifiable source URL. Images are not fabricated.</span></div>
            {groundedSearchError && <p className="recipe-filter-warning" role="status">{groundedSearchError}</p>}
            {onlineProviderWarning && <p className="recipe-filter-warning" role="status">{onlineProviderWarning}</p>}
            {recipeFilterOptionsError && <p className="recipe-filter-warning" role="status">Cuisine and category options could not be loaded: {recipeFilterOptionsError} <button type="button" onClick={() => {setRecipeFilterOptionsError("");setRecipeFilterOptionsLoaded(false);}}>Retry filters</button></p>}
            {recentRecipeSearches.length > 0 && <div className="recent-searches"><span>Recent</span>{recentRecipeSearches.map(item => <button type="button" key={item} onClick={() => {resetOnlineSearch();setIngredientName(item);setRecipeRetry(value => value + 1);}}>{item}</button>)}</div>}
            {onlineSearchStatus === "loading" && <div className="recipe-search-status" role="status"><LoaderCircle className="spin" size={20}/> Searching available recipe providers…</div>}
            {onlineSearchStatus === "error" && <div className="recipe-search-error" role="alert"><div><b>Recipe search is temporarily unavailable.</b><span>{onlineSearchError}</span></div><button className="secondary-button" onClick={() => setRecipeRetry(value => value + 1)}><RefreshCw size={15}/> Try again</button></div>}
            {onlineSearchStatus === "idle" && <div className="recipe-search-status">Search for a dish, cuisine or ingredient, or choose filters to explore provider results.</div>}
            {onlineSearchStatus === "success" && onlineRecipes.length === 0 && !groundedRecipes.length && !generatedRecipe && <div className="empty-state recipe-empty"><div className="empty-icon"><Search size={20}/></div><h4>No matching provider recipes</h4><p>We’ll look for published recipes through Google Search grounding when you have accepted the AI data-use notice. If a source can’t be verified, it won’t be shown as a published recipe.</p>{groundedSearchBusy && <p role="status"><LoaderCircle className="spin" size={15}/> Searching published recipe sources…</p>}{groundedSearchError && <p className="recipe-generation-error" role="status">{groundedSearchError}</p>}{ingredientName.trim() && <button className="soft-button" type="button" disabled={recipeGenerating || groundedSearchBusy} onClick={() => void generateAiRecipe()}>{recipeGenerating ? <><LoaderCircle className="spin" size={15}/> Creating recipe…</> : <><Sparkles size={15}/> Generate a clearly labeled AI recipe</>}</button>}{recipeGenerationError && <p className="recipe-generation-error" role="alert">{recipeGenerationError}</p>}</div>}
            {generatedRecipe && generatedRecipe.name.trim() && <section className="generated-recipe panel">
              <button className="generated-recipe-dismiss" type="button" aria-label="Close generated recipe" onClick={() => setGeneratedRecipe(null)}><X size={18}/></button>
              <RecipeCard
                recipe={{ ...generatedRecipe, title: generatedRecipe.name, source: "Savora AI" }}
                badge="AI-generated · Not published"
                details={[`${generatedRecipe.ingredients.length} ingredients`, `${generatedRecipe.servings} servings`]}
                favorite={data.savedRecipes.some(recipe => recipe.title === generatedRecipe.name && recipe.kind === "ai_generated")}
                onView={() => setSelectedSavedRecipe(generatedSavedRecipe(generatedRecipe))}
                onFavorite={() => {
                  const saved = data.savedRecipes.find(recipe => recipe.title === generatedRecipe.name && recipe.kind === "ai_generated");
                  if (saved) removeSavedRecipe(saved);
                  else saveRecipeToLibrary(generatedSavedRecipe(generatedRecipe));
                }}
              />
              <button className="secondary-button planner-link-button" type="button" onClick={() => addAiRecipeIngredients(generatedRecipe.ingredients)}><ShoppingBasket size={15}/> Add ingredients to shopping</button>
            </section>}
            {onlineSearchStatus === "success" && onlineRecipes.length > 0 && <div className="recipe-grid online-recipe-grid">{onlineRecipes.map(recipe => {
              const id = `${recipe.provider}:${recipe.id}`;
              const source = recipe.provider === "spoonacular" ? "Spoonacular" : recipe.provider === "google_search" ? "Google Search" : "TheMealDB";
              return <RecipeCard
                key={id}
                recipe={{ ...recipe, title: recipe.name, source }}
                badge={["Published", source, recipe.cuisine, recipe.category].filter(Boolean).join(" · ")}
                details={[recipe.cookingMinutes ? `${recipe.cookingMinutes} min` : "", `${recipe.ingredients.length} listed ingredients`]}
                favorite={data.favorites.includes(id)}
                onView={() => setSelectedOnlineRecipe(recipe)}
                onFavorite={() => toggleFavorite(id, onlineSavedRecipe(recipe))}
              />;
            })}</div>}
            {onlineSearchStatus === "success" && onlineRecipes.length > 0 && <p className="provider-attribution">Results are shown in pages of 12. Preparation times, serving sizes and nutrition are not provided here unless stated by the source.</p>}
            {groundedRecipes.length > 0 && <section className="grounded-recipe-results"><p className="eyebrow">PUBLISHED WEB RECIPES · GOOGLE SEARCH GROUNDED</p><div className="recipe-grid online-recipe-grid">{groundedRecipes.map(recipe => {
              const id = `${recipe.provider}:${recipe.id}`;
              return <RecipeCard
                key={id}
                recipe={{ ...recipe, title: recipe.name, source: "Google Search" }}
                badge="Published online · Source checked"
                details={[recipe.cookingMinutes ? `${recipe.cookingMinutes} min` : "", `${recipe.ingredients.length} ingredients`]}
                favorite={data.favorites.includes(id)}
                onView={() => setSelectedOnlineRecipe(recipe)}
                onFavorite={() => toggleFavorite(id, onlineSavedRecipe(recipe))}
              />;
            })}</div></section>}
            {onlineMoreError && <p className="recipe-filter-warning" role="alert">Could not load the next page: {onlineMoreError}</p>}
            {onlineSearchStatus === "success" && onlineHasMore && <button className="load-more-recipes" type="button" disabled={onlineLoadingMore} onClick={() => setOnlinePage(value => value + 1)}>{onlineLoadingMore ? <><LoaderCircle className="spin" size={15}/> Loading more…</> : "Load more recipes"}</button>}
          </> : recipeMode === "Kitchen" ? <>

            {kitchenStock === "[]" ? (
              <div className="recipe-search-status">
                Add groceries to your Kitchen to discover recipes.
                <button className="soft-button"
                  onClick={() => navigateTo("Kitchen")}>
                  Add groceries
                </button>
              </div>
            ) : !authenticated ? (
              <p>Please sign in to generate kitchen recipes.</p>
            ) : !aiDataConsent ? (
              <div className="recipe-search-status">
                <p>Accept the AI data-use notice to continue.</p>
                <button className="soft-button"
                  onClick={() => setChatOpen(true)}>
                  Review AI notice
                </button>
              </div>
            ) : !kitchenResult ? (
              <div className="recipe-search-status">
                <LoaderCircle className="spin" size={18}/>
                Creating recipes from your kitchen ingredients...
              </div>
            ) : kitchenResult.error ? (
              <div className="recipe-search-status">
                <p>{kitchenResult.error}</p>
                <button className="soft-button"
                  onClick={() => setKitchenRetry(n => n + 1)}>
                  Retry
                </button>
              </div>
            ) : (
              <>
                <p className="panel-copy">
                  Personalized recipes using your available groceries.
                  Check freshness, quantities and package labels.
                </p>

                <div className="recipe-grid">
                  {kitchenResult.recipes.map(recipe => (
                    <RecipeCard
                      key={recipe.id}
                      recipe={recipe}
                      badge="AI-generated - From your kitchen"
                      favorite={data.favorites.includes(recipe.id)}
                      onView={() => setSelectedSavedRecipe(recipe)}
                      onFavorite={() =>
                        data.favorites.includes(recipe.id)
                          ? removeSavedRecipe(recipe)
                          : saveRecipeToLibrary(recipe)
                      }
                    />
                  ))}
                </div>

                {!kitchenResult.recipes.length && (
                  <p>No suitable recipe found with these ingredients.</p>
                )}

                <button className="soft-button"
                  onClick={() => setKitchenRetry(n => n + 1)}>
                  Find more recipes
                </button>
              </>
            )}
          </> : <section className="saved-recipes-view">
            <div><p className="eyebrow">YOUR COOKBOOK</p><h3>My Recipes</h3><p>Saved provider recipes and clearly labeled Savora/AI recipes from your account.</p></div>
            {favoriteLookupBusy && <p className="recipe-search-status" role="status"><LoaderCircle className="spin" size={16}/> Restoring titles and details for saved recipes…</p>}
            {favoriteLookupError && <p className="recipe-filter-warning" role="alert">{favoriteLookupError}</p>}
            {savedRecipes.length ? <div className="recipe-grid">{savedRecipes.map(recipe => {
              const onlineRecipe = legacyOnlineRecipes.find(item => `${item.provider}:${item.id}` === recipe.id);
              const badge = recipe.kind === "published" ? `Published · ${recipe.provider}` : recipe.kind === "ai_generated" ? "AI-generated · Not published" : recipe.provider;
              return <RecipeCard
                key={recipe.id}
                recipe={{ ...recipe, source: recipe.provider }}
                badge={badge}
                details={[`${recipe.ingredients.length} ingredients`, recipe.cookingMinutes ? `${recipe.cookingMinutes} min` : ""]}
                favorite
                onView={() => onlineRecipe ? setSelectedOnlineRecipe(onlineRecipe) : setSelectedSavedRecipe(recipe)}
                onFavorite={() => removeSavedRecipe(recipe)}
              />;
            })}</div> : favoriteLookupBusy ? null : <div className="empty-state recipe-empty"><div className="empty-icon"><BookOpen size={20}/></div><h4>No saved recipes yet</h4><p>Save a recipe from Explore, Cook with my ingredients, or a Savora AI recipe card. This cookbook uses your saved recipes, not sample entries.</p></div>}
          </section>}
        </section>}

        {view === "Scan" && <section className="scan-layout">
          <div className="panel scan-panel"><div className="panel-heading"><div><p className="eyebrow">ADD GROCERIES</p><h3>Scan a barcode</h3></div><Camera size={21}/></div><p className="panel-copy">Use your camera or enter a product barcode. Product details come from Open Food Facts; batch dates are not read from a barcode.</p>
            {cameraOn ? <div className="camera-frame"><video ref={videoRef} autoPlay muted playsInline/><button className="stop-camera" onClick={() => {setCameraOn(false);cleanupCameraRef.current?.();}}>Stop camera</button></div> : <div className="camera-actions"><button className="secondary-button" onClick={() => setCameraOn(true)}><Camera size={17}/> Open camera</button><span>Allow camera permission when your browser asks.</span></div>}
            <form className="barcode-form" onSubmit={event => {event.preventDefault();void lookupBarcode(barcode);}}><label>Barcode digits<input inputMode="numeric" value={barcode} onChange={event => setBarcode(event.target.value)} placeholder="Enter 8–14 digits"/></label><button className="add-button" disabled={scanBusy}>{scanBusy ? "Looking up…" : "Look up product"}</button></form>
            <button className="text-action" onClick={() => barcodeImageInputRef.current?.click()}><FileImage size={15}/> Upload barcode image</button>
            {product && <div className="product-result"><div><b>{product.name}</b><span>{product.brand || "Brand not listed"} · Source: {product.source}</span></div><button className="add-button" onClick={addProduct}>Add to kitchen</button></div>}
          </div>
          <div className="panel scan-panel autofresh-panel">
            <div className="panel-heading"><div><p className="eyebrow">SAVORA AUTOFRESH</p><h3>One bill. Every ingredient.</h3></div><FileImage size={21}/></div>
            <p className="panel-copy">Recognized, selected groceries import automatically. Uncertain lines require review; unpaid invoices are not imported. Check reminders are not expiry predictions; review imported items or undo the receipt afterward.</p>
            <div className="autofresh-indicator"><Sparkles size={15}/><span>One bill. Every ingredient. Smart freshness reminders.</span></div>
            <label className="autofresh-consent"><input type="checkbox" checked={receiptAiConsent} disabled={receiptSaveBusy || receiptEnhanceBusy || receiptBusy} onChange={event=>setReceiptAiConsent(event.target.checked)}/><span>Use Gemini to read receipt images before importing (recommended). I agree to send the image and OCR text to Google Gemini for this scan.</span></label>
            <label className="upload-zone"><Upload size={23}/><b>{receiptBusy ? "Reading receipt…" : "Scan one grocery receipt"}</b><span>Clear receipts save automatically · On-device OCR · JPG, PNG or WebP</span><input ref={receiptInputRef} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={receiptBusy || receiptSaveBusy || receiptEnhanceBusy} onChange={event => {void startReceiptOcr(event.target.files?.[0]);event.currentTarget.value="";}}/></label>
            <div className="autofresh-actions"><button className="soft-button" type="button" disabled={receiptAutoSaved || receiptBusy || receiptEnhanceBusy || receiptSaveBusy} onClick={()=>void enhanceReceiptWithAi()}>{receiptEnhanceBusy ? <><LoaderCircle className="spin" size={15}/> Gemini is reading the image…</> : <><Sparkles size={15}/> Improve extraction with Gemini</>}</button></div>
            <p className="safety-note">Choose a receipt, tick the Gemini consent checkbox, then tap Improve extraction. If OCR finds no items, Gemini can still read the original image. Imported receipts must be undone before correction.</p>
            {receiptError && <p className="recipe-filter-warning" role="alert">{receiptError}</p>}
            {receiptSaveBusy && <p className="recipe-search-status" role="status"><LoaderCircle className="spin" size={16}/> Automatically saving recognized groceries to My Kitchen…</p>}
            {receiptRows.length > 0 && <div className="autofresh-review">
              <div className="autofresh-review-heading"><div><strong>{receiptRows.length} receipt item{receiptRows.length === 1 ? "" : "s"} found</strong><small>{receiptAutoSaved ? `${receiptImportedItems.length} imported item${receiptImportedItems.length === 1 ? "" : "s"} are now in Your Kitchen.` : "Review uncertain or non-food items before adding them to your Kitchen."}</small></div>{receiptAlreadyImported && <span className="autofresh-duplicate">{activeReceiptImport?.undoneAt ? "Import undone · ready to re-import" : receiptCanRestore ? "Groceries missing · restore available" : "Already imported"}</span>}</div>
              {receiptReconciliation.lineAmountTotal !== null && receiptReconciliation.printedTotal !== null && <p className="safety-note" role="status">
                Receipt check: identified line amounts total {formatReceiptMoney(receiptReconciliation.lineAmountTotal)} versus printed total {formatReceiptMoney(receiptReconciliation.printedTotal)}.
                {receiptReconciliation.reconciled ? " Amounts reconcile." : ` Difference ${formatReceiptMoney(Math.abs(receiptReconciliation.difference ?? 0))}; no prices were adjusted to force a match.`}
              </p>}
              {receiptAutoSaved && <div className="autofresh-indicator" role="status"><Check size={15}/><span>Groceries automatically added to Your Kitchen. Review each imported date label; check reminders are not expiry dates.</span></div>}
              {!receiptAutoSaved && !receiptIsUnpaid(receiptOcrText) && <button className="save-button" type="button" disabled={receiptBusy || receiptEnhanceBusy || receiptSaveBusy || (receiptAlreadyImported && !activeReceiptImport?.undoneAt && !receiptCanRestore)} onClick={()=>{if (!receiptCanRestore || window.confirm("Restore selected groceries to Kitchen? Only restore items you still have. Your existing receipt expense will not change.")) void saveReceiptRows({confirmed:true});}}>{receiptSaveBusy ? "Importing…" : receiptCanRestore ? "Restore selected groceries" : "Confirm & import selected groceries"}</button>}
              <div className="autofresh-receipt-fields">
                <label>Purchase date<input type="date" value={receiptPurchaseDate} disabled={receiptAutoSaved || receiptSaveBusy} onChange={event => updateReceiptPurchaseDate(event.target.value)}/></label>
                <label>Receipt total<input type="number" min="0" step=".01" value={receiptTotal} disabled={receiptAutoSaved || receiptSaveBusy} onChange={event => setReceiptTotal(event.target.value)} placeholder="Not detected"/></label>
                <label>Store, if printed<input maxLength={120} value={receiptMerchant} disabled={receiptAutoSaved || receiptSaveBusy} onChange={event => setReceiptMerchant(event.target.value)} placeholder="Optional"/></label>
              </div>
              <div className="autofresh-bulk-tools">
                {!receiptAutoSaved && <button className="text-action" type="button" onClick={()=>setReceiptRows(current=>[...current,buildReceiptRow({id:crypto.randomUUID(),name:"",sourceLine:"Manually added",include:true},receiptPurchaseDate)])}>+ Add missing item</button>}
                <button className="text-action" type="button" disabled={receiptAutoSaved || receiptSaveBusy} onClick={() => setReceiptRows(current => current.map(row => ({...row,include:!needsFoodReview(row.name)})))}>Select all</button>
                <button className="text-action" type="button" disabled={receiptAutoSaved || receiptSaveBusy} onClick={() => setReceiptRows(current => current.map(row => ({...row,include:false})))}>Clear selection</button>
                <label>Storage for selected<select disabled={receiptAutoSaved || receiptSaveBusy} value={receiptBulkStorage} onChange={event => setReceiptBulkStorage(event.target.value as StorageLocation)}>{["Fridge","Freezer","Pantry","Room temperature"].map(value=><option key={value}>{value}</option>)}</select></label>
                <button className="soft-button" type="button" disabled={receiptAutoSaved || receiptSaveBusy} onClick={() => setReceiptRows(current => current.map(row => row.include ? buildReceiptRow({...row,location:receiptBulkStorage},receiptPurchaseDate) : row))}>Apply</button>
              </div>
              {receiptNeedsAttention.length > 0 && <details className="autofresh-attention"><summary>Needs attention · {receiptNeedsAttention.length} item{receiptNeedsAttention.length === 1 ? "" : "s"}</summary><ul>{receiptNeedsAttention.map(row => {
                const invalid = !row.name.trim() || (row.quantity !== null && (!Number.isFinite(row.quantity) || row.quantity <= 0))
                  || (row.price !== null && (!Number.isFinite(row.price) || row.price < 0));
                return <li key={`attention-${row.id}`}><strong>{row.name || "Unidentified receipt line"}</strong> — {invalid || row.confidence === "low" ? "Not automatically imported; review the printed receipt and select it if correct." : row.dateKind === "check_package_label" ? `Check the package label by ${row.reminderDate}.` : `Check storage conditions by ${row.reminderDate}.`}</li>;
              })}</ul><small>Check reminders are not expiry or safety predictions. Other valid groceries import without waiting.</small></details>}
              <div className="autofresh-items" id="autofresh-imported-items">{receiptRows.map(row => {
                const dateLabel = row.dateKind === "confirmed_package_date" ? "Confirmed package date"
                  : row.dateKind === "estimated_storage_reminder" ? "Estimated storage reminder"
                    : row.dateKind === "check_package_label" ? "Check package label"
                      : row.dateKind === "check_storage_conditions" ? "Check storage conditions" : "Date unavailable";
                return <article className={`autofresh-item ${!row.include ? "not-selected" : ""}`} key={row.id}>
                  <div className="autofresh-item-title">
                    <label className="autofresh-select"><input type="checkbox" checked={row.include} disabled={receiptAutoSaved || receiptSaveBusy} onChange={event => updateReceiptRow(row.id,{include:event.target.checked})}/><span>{row.name || "Unnamed receipt item"}</span></label>
                    {needsFoodReview(row.name) && <small className="autofresh-catalog-match">Check that this is an edible grocery before selecting.</small>}
                    {row.confidence && <small className="autofresh-catalog-match">{row.confidence === "low" ? "Needs review" : `${row.confidence} extraction confidence`}</small>}
                    {!receiptAutoSaved && <button className="text-action" type="button" aria-label={`Remove ${row.name} from this import`} onClick={() => setReceiptRows(current => current.filter(item=>item.id!==row.id))}><Trash2 size={15}/></button>}
                  </div>
                  <div className="autofresh-item-fields">
                    <label>Product name<input value={row.name} disabled={receiptAutoSaved || receiptSaveBusy} onChange={event=>updateReceiptRow(row.id,{name:event.target.value})}/></label><label>Brand<input value={row.brand} maxLength={100} disabled={receiptAutoSaved || receiptSaveBusy} onChange={event=>updateReceiptRow(row.id,{brand:event.target.value})} placeholder="Not printed"/></label>
                    <label>Quantity<input type="number" min=".01" step=".01" value={row.quantity ?? ""} disabled={receiptAutoSaved || receiptSaveBusy} onChange={event=>updateReceiptRow(row.id,{quantity:event.target.value ? Number(event.target.value) : null})} placeholder="Check receipt"/></label>
                    <label>Unit<input value={row.unit} maxLength={24} disabled={receiptAutoSaved || receiptSaveBusy} onChange={event=>updateReceiptRow(row.id,{unit:event.target.value})} placeholder="item"/></label>
                    <label>Package size<input value={row.packageSize} maxLength={50} disabled={receiptAutoSaved || receiptSaveBusy} onChange={event=>updateReceiptRow(row.id,{packageSize:event.target.value})} placeholder="Not printed"/></label>
                    <label>Unit price<input type="number" min="0" step=".01" value={row.unitPrice ?? ""} disabled={receiptAutoSaved || receiptSaveBusy} onChange={event=>updateReceiptRow(row.id,{unitPrice:event.target.value ? Number(event.target.value) : null})} placeholder="Not detected"/></label>
                    <label>Line price<input type="number" min="0" step=".01" value={row.price ?? ""} disabled={receiptAutoSaved || receiptSaveBusy} onChange={event=>updateReceiptRow(row.id,{price:event.target.value ? Number(event.target.value) : null})} placeholder="Not detected"/></label>
                    <label>Category<select value={row.category} disabled={receiptAutoSaved || receiptSaveBusy} onChange={event=>updateReceiptRow(row.id,{category:event.target.value})}>{["Produce","Dairy","Grains","Protein","Bakery","Frozen","Pantry","Other"].map(value=><option key={value}>{value}</option>)}</select></label>
                    <label>Storage<select value={row.location} disabled={receiptAutoSaved || receiptSaveBusy} onChange={event=>updateReceiptRow(row.id,{location:event.target.value as StorageLocation})}>{["Fridge","Freezer","Pantry","Room temperature"].map(value=><option key={value}>{value}</option>)}</select></label>
                    <label>Actual package date (optional)<input type="date" value={row.actualPackageDate} disabled={receiptAutoSaved || receiptSaveBusy} onChange={event=>updateReceiptRow(row.id,{actualPackageDate:event.target.value})}/></label>
                  </div>
                  {row.catalogMatch && <small className="autofresh-catalog-match">Open Food Facts match to review: {row.catalogMatch}</small>}
                  <div className={`autofresh-date ${row.dateKind === "estimated_storage_reminder" ? "estimated" : ""}`}>
                    <strong>{dateLabel}{row.reminderDate ? ` · ${row.reminderDate}` : ""}</strong>
                    {row.duration && <span>FoodKeeper range: {row.duration}{row.dateKind === "estimated_storage_reminder" ? "; reminder uses the earlier end." : "."}</span>}
                    {row.referenceSource && <span>Reference: {row.referenceSource}{row.referenceId ? ` · ${row.referenceId}` : ""}</span>}
                    {row.sourceUrl && <a href={row.sourceUrl} target="_blank" rel="noreferrer">View reference source</a>}
                    {row.assumptions && <small>{row.assumptions}</small>}
                  </div>
                  {row.sourceLine && <details className="autofresh-source-line"><summary>Printed receipt line</summary><span>{row.sourceLine}</span></details>}
                </article>;
              })}</div>

              <div className="autofresh-actions">
                
                {!receiptAutoSaved && !receiptIsUnpaid(receiptOcrText) && <button className="save-button" type="button" disabled={receiptBusy || receiptEnhanceBusy || receiptSaveBusy || (receiptAlreadyImported && !activeReceiptImport?.undoneAt && !receiptCanRestore)} onClick={()=>{if (!receiptCanRestore || window.confirm("Restore selected groceries to Kitchen? Only restore items you still have. Your existing receipt expense will not change.")) void saveReceiptRows({confirmed:true});}}>{receiptSaveBusy ? "Retrying import…" : receiptCanRestore ? "Restore selected groceries" : "Confirm & import selected groceries"}</button>}
                {receiptAutoSaved && <>
                  <button className="text-action" type="button" onClick={()=>document.getElementById("autofresh-imported-items")?.scrollIntoView({behavior:"smooth",block:"start"})}>Review Imported Items</button>
                  <button className="soft-button" type="button" onClick={()=>navigateTo("Kitchen")}>View Kitchen <ArrowRight size={15}/></button>
                  <button className="text-action" type="button" disabled={receiptUndoBusy || !receiptImportedItems.length} onClick={()=>void undoReceiptImport()}>{receiptUndoBusy ? "Undoing…" : "Undo Import"}</button>
                </>}
              </div>
              {receiptIsUnpaid(receiptOcrText) && <p className="safety-note" role="alert">Unpaid invoice: no groceries or expenses will be imported. Scan the completed purchase receipt instead.</p>}
              {!receiptPurchaseDate && <p className="safety-note">Purchase date not detected. Confirm to add groceries to Kitchen without recording a budget expense.</p>}
              {!receiptTotal.trim() && <p className="safety-note">No receipt total was detected. Enter the printed total to record spending, or confirm groceries only.</p>}
              {receiptRows.some(row=>row.include && row.quantity===null) && <p className="safety-note">Some quantities are unprinted or unreadable and remain unknown; they are not estimated.</p>}
              {receiptAlreadyImported && activeReceiptImport?.undoneAt && <p className="safety-note">This receipt was undone earlier. Confirm to import the corrected groceries again.</p>}
            </div>}
            <div className="foodkeeper-catalog">
              <div><strong>FoodKeeper storage references</strong><small>USDA FSIS · {foodKeeperMetadata.productCount} catalogue entries · source data modified {foodKeeperMetadata.modified}</small></div>
              <label>Search reference foods<input value={foodKeeperQuery} onChange={event=>setFoodKeeperQuery(event.target.value)} placeholder="Search milk, rice, eggs…"/></label>
              {foodKeeperResults.map(product=>{
                const refs=(["Fridge","Freezer","Pantry","Room temperature"] as StorageLocation[]).flatMap(location=>{const reference=getStorageReference(product,location);return reference?[reference]:[];});
                return <article key={product.ID}><strong>{product.Name}{product.Name_subtitle?` · ${product.Name_subtitle}`:""}</strong><small>{product.Category}</small>{refs.map(reference=><span key={reference.location}>{reference.location}: {reference.durationMin}–{reference.durationMax} {reference.durationUnit.toLowerCase()}</span>)}</article>;
              })}
              {foodKeeperQuery.trim() && !foodKeeperResults.length && <small>No FoodKeeper item matched that search. AutoFresh will not invent a shelf-life reference.</small>}
              <small>Reference durations are storage guidance, not manufacturer dates or safety guarantees.</small>
            </div>
          </div>
          <div className="panel recognition-note"><div className="panel-heading"><div><p className="eyebrow">GEMINI IMAGE RECOGNITION</p><h3>Photograph ingredients</h3></div><ImagePlus size={21}/></div><p className="panel-copy">Image is sent to Google Gemini only after you accept the AI data-use notice. Predictions are candidates, not facts; review names and amounts before adding them.</p><button className="soft-button" type="button" disabled={recognitionBusy} onClick={() => ingredientImageInputRef.current?.click()}>{recognitionBusy ? <><LoaderCircle className="spin" size={15}/> Identifying…</> : <><Camera size={15}/> Choose or take a photo</>}</button>
            {recognitionError && <p className="recipe-filter-warning" role="alert">{recognitionError}</p>}
            {recognizedIngredients.length > 0 && <div className="receipt-review"><p>Review every candidate. Confidence reflects the model&apos;s estimate and may be wrong.</p>{recognizedIngredients.map((item,index) => <div className="recognized-ingredient-row" key={`${item.name}-${index}`}><input type="checkbox" checked={item.include} aria-label={`Include ${item.name}`} onChange={event => setRecognizedIngredients(current => current.map((candidate,candidateIndex) => candidateIndex === index ? {...candidate,include:event.target.checked} : candidate))}/><input aria-label="Ingredient name" value={item.name} onChange={event => setRecognizedIngredients(current => current.map((candidate,candidateIndex) => candidateIndex === index ? {...candidate,name:event.target.value} : candidate))}/><input aria-label="Amount and unit" value={item.amount} placeholder="Amount and unit" onChange={event => setRecognizedIngredients(current => current.map((candidate,candidateIndex) => candidateIndex === index ? {...candidate,amount:event.target.value} : candidate))}/><small>{item.confidence} confidence</small></div>)}<button className="add-button" type="button" onClick={saveRecognizedIngredients}>Add reviewed ingredients</button></div>}
            <button className="text-action" type="button" onClick={() => {navigateTo("Kitchen");setShowItemForm(true);}}>Add manually <ArrowRight size={14}/></button>
          </div>
        </section>}

        {view === "Shop" && <section className="panel full-panel"><div className="panel-heading"><div><p className="eyebrow">YOUR SHOPPING LIST</p><h3>{data.shopping.filter(item => !item.checked).length} to pick up</h3></div><ListChecks size={21}/></div><form className="inline-add" onSubmit={event => {event.preventDefault();addToShopping(shopName);setShopName("");}}><input value={shopName} onChange={event => setShopName(event.target.value)} placeholder="Add an item to your list"/><button className="add-button"><Plus size={17}/> Add</button></form>{data.shopping.length ? <div className="shopping-list">{data.shopping.map(item => <div className={`shopping-row ${item.checked ? "checked" : ""}`} key={item.id}><input type="checkbox" checked={item.checked} onChange={event => setData(current => ({...current,shopping:current.shopping.map(row => row.id === item.id ? {...row,checked:event.target.checked} : row)}))}/><span>{item.name}</span><small>{item.displayQuantity ?? `${item.quantity} ${item.unit}`}</small><button aria-label={`Remove ${item.name}`} onClick={() => setData(current => ({...current,shopping:current.shopping.filter(row => row.id !== item.id)}))}><Trash2 size={16}/></button></div>)}</div> : <EmptyState title="Your list is empty" body="Add items you need to buy. Items are saved on this device."/>}</section>}

        {view === "Budget" && <section className="budget-view">
          <div className="panel budget-ledger">
            <div className="panel-heading"><div><p className="eyebrow">MONTHLY LIMIT · {data.preferences.currency}</p><h3>{data.budget ? formatCurrency(data.budget) : "Set your grocery budget"}</h3></div><Wallet size={21}/></div>
            <form className="inline-add" onSubmit={event => {event.preventDefault();setData(current=>({...current,budget:Number(budgetInput)||0}));setBudgetInput("");notify("Budget updated.");}}>
              <input aria-label={`Monthly budget in ${data.preferences.currency}`} type="number" min="0" value={budgetInput} onChange={event=>setBudgetInput(event.target.value)} placeholder={`Monthly budget in ${data.preferences.currency}`}/><button className="add-button">Save budget</button>
            </form>
            <div className="budget-summary"><div><span>This month’s expenses</span><b>{formatCurrency(expensesTotal)}</b></div><div><span>Remaining</span><b>{data.budget ? formatCurrency(remainingBudget) : "Set a budget"}</b></div></div>
            <form className="inline-add" onSubmit={event=>{event.preventDefault();if(!expenseName.trim()||Number(expenseAmount)<=0)return;setData(current=>({...current,expenses:[{id:crypto.randomUUID(),name:expenseName.trim(),amount:Number(expenseAmount),date:localDateKey(new Date())},...current.expenses]}));setExpenseName("");setExpenseAmount("");notify("Expense recorded.");}}>
              <input value={expenseName} onChange={event=>setExpenseName(event.target.value)} placeholder="Expense description"/><input aria-label={`Expense amount in ${data.preferences.currency}`} type="number" min="0" step=".01" value={expenseAmount} onChange={event=>setExpenseAmount(event.target.value)} placeholder={`Amount ${data.preferences.currency}`}/><button className="add-button"><Plus size={17}/> Record</button>
            </form>
            {data.expenses.length ? <div className="expense-list">{data.expenses.map(item=><div className="expense-row" key={item.id}><span><b>{item.name}</b><small>{item.date}</small></span><strong>{formatCurrency(item.amount)}</strong><button aria-label={`Delete ${item.name} expense`} onClick={()=>setData(current=>({...current,expenses:current.expenses.filter(row=>row.id!==item.id)}))}><Trash2 size={16}/></button></div>)}</div>:<EmptyState title="No expenses recorded" body="Add a grocery expense to track your actual budget. No amounts are estimated."/>}
          </div>
          <div className="panel budget-ledger"><p className="eyebrow">RECEIPT HISTORY</p><h3>Review previous imports</h3><p className="panel-copy">Undo a wrong receipt to remove its linked groceries and expense together.</p>{data.receiptImports.filter(item=>!item.undoneAt).map(item=><div className="expense-row" key={item.fingerprint}><span><b>{item.purchaseDate || "Date not detected"}</b><small>{item.itemCount} items · {item.total === null ? "Total unknown" : formatCurrency(item.total)}</small></span><button className="text-action" disabled={receiptUndoBusy || receiptSaveBusy} onClick={()=>{if(window.confirm("Undo this receipt and remove only its linked groceries and expense?")) void undoReceiptImport(item.fingerprint);}}>Undo</button></div>)}</div>
          <div className="panel budget-ledger"><p className="eyebrow">DATA NOTE</p><h3>Only recorded numbers</h3><p className="panel-copy">Your remaining budget is calculated using recorded purchases in the current calendar month. Older expenses remain in the ledger. Savora does not read bank transactions or create expenses from recipe or inventory actions.</p></div>
        </section>}
      </main>

      <nav className="bottom-nav" aria-label="Mobile navigation">{(["Today","Kitchen","Scan","Recipes","Shop"] as View[]).map(item=><button key={item} className={`${view===item?"active":""} ${item==="Scan"?"scan-tab":""}`} onClick={() => item === "Scan" ? openScan() : navigateTo(item)}>{item==="Today"?<Leaf size={20}/>:item==="Kitchen"?<Refrigerator size={20}/>:item==="Scan"?<span className="scan-button"><Camera size={21}/></span>:item==="Recipes"?<CookingPot size={20}/>:<ShoppingBasket size={20}/>}<span>{item}</span></button>)}</nav>

      <input ref={barcodeImageInputRef} className="visually-hidden" type="file" accept="image/*" capture="environment" onChange={event => {void decodeBarcodeImage(event.currentTarget.files?.[0]);event.currentTarget.value="";}}/>
      <input ref={ingredientImageInputRef} className="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={recognitionBusy} onChange={event => {void recognizeIngredientPhoto(event.currentTarget.files?.[0]);event.currentTarget.value="";}}/>
      <AnimatePresence>{scanSheetOpen && <motion.div className="modal-backdrop" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} onMouseDown={() => setScanSheetOpen(false)}><motion.div className="modal scan-sheet" initial={{y:24,opacity:0}} animate={{y:0,opacity:1}} exit={{y:18,opacity:0}} onMouseDown={event=>event.stopPropagation()}><div className="modal-heading"><div><p className="eyebrow">QUICK ADD</p><h3>How would you like to scan?</h3></div><button aria-label="Close scan actions" onClick={() => setScanSheetOpen(false)}><X size={20}/></button></div><div className="scan-action-list"><button onClick={() => {setScanSheetOpen(false);receiptInputRef.current?.click();}}><span><FileImage size={19}/></span><b>Scan receipt</b><small>Automatically add detected groceries to My Kitchen</small><ArrowRight size={16}/></button><button onClick={() => {setScanSheetOpen(false);setCameraOn(true);}}><span><Camera size={19}/></span><b>Scan barcode</b><small>Use camera to look up product information</small><ArrowRight size={16}/></button><button onClick={() => {setScanSheetOpen(false);navigateTo("Scan");ingredientImageInputRef.current?.click();}}><span><Leaf size={19}/></span><b>Photograph ingredients</b><small>Gemini suggestions are reviewed before saving</small><ArrowRight size={16}/></button><button onClick={() => {setScanSheetOpen(false);barcodeImageInputRef.current?.click();}}><span><Upload size={19}/></span><b>Upload barcode image</b><small>Read a barcode from a saved photo</small><ArrowRight size={16}/></button><button onClick={() => {setScanSheetOpen(false);navigateTo("Kitchen");setShowItemForm(true);}}><span><Plus size={19}/></span><b>Add manually</b><small>Enter item name, amount and storage</small><ArrowRight size={16}/></button></div></motion.div></motion.div>}</AnimatePresence>

      <AnimatePresence>{showItemForm && <motion.div className="modal-backdrop" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} onMouseDown={()=>{setShowItemForm(false);setEditingItemId(null);}}><motion.div className="modal" initial={{y:24,opacity:0}} animate={{y:0,opacity:1}} exit={{y:18,opacity:0}} onMouseDown={event=>event.stopPropagation()}><div className="modal-heading"><div><p className="eyebrow">YOUR INVENTORY</p><h3>{editingItemId ? "Edit grocery batch" : "Add grocery batch"}</h3></div><button aria-label="Close" onClick={()=>{setShowItemForm(false);setEditingItemId(null);}}><X size={20}/></button></div><form className="item-form" onSubmit={submitNewItem}><label>Grocery name<input autoFocus required value={name} onChange={event=>setName(event.target.value)} placeholder="e.g. Brown rice"/></label><div className="form-pair"><label>Category<select value={category} onChange={event=>setCategory(event.target.value)}>{["Other","Produce","Dairy","Grains","Protein","Bakery","Frozen","Pantry"].map(option=><option key={option}>{option}</option>)}</select></label><label>Storage<select value={location} onChange={event=>setLocation(event.target.value)}>{["Fridge","Freezer","Pantry","Room temperature"].map(option=><option key={option}>{option}</option>)}</select></label></div><div className="form-pair"><label>Quantity<input required type="number" min=".01" step=".01" value={quantity} onChange={event=>setQuantity(event.target.value)}/></label><label>Unit<select value={unit} onChange={event=>setUnit(event.target.value)}>{["pcs","g","kg","ml","l","pack","slices"].map(option=><option key={option}>{option}</option>)}</select></label></div><div className="form-pair"><label>Purchase date<input type="date" value={purchaseDate} onChange={event=>setPurchaseDate(event.target.value)}/></label><label>Labelled use-by / reminder<input type="date" value={useBy} onChange={event=>setUseBy(event.target.value)}/></label></div><div className="form-pair"><label>Estimated shelf life (days)<input type="number" min="1" step="1" value={shelfLife} onChange={event=>setShelfLife(event.target.value)} placeholder="Optional"/></label><label>Purchase cost (optional)<input type="number" min="0" step=".01" value={cost} onChange={event=>setCost(event.target.value)} placeholder="₹"/></label></div><label>Notes<input value={itemNotes} onChange={event=>setItemNotes(event.target.value)} placeholder="Optional notes"/></label><p className="safety-note">Each addition creates a separate batch. Reminder dates are not food-safety guarantees.</p><button className="save-button"><Check size={18}/> {editingItemId ? "Save changes" : "Save batch"}</button></form></motion.div></motion.div>}</AnimatePresence>

      <AnimatePresence>{selectedRecipe && <motion.div className="modal-backdrop" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} onMouseDown={()=>{setSelectedRecipe(null);setCookStep(null);}}>
        <motion.div className="modal recipe-modal" initial={{y:24,opacity:0}} animate={{y:0,opacity:1}} exit={{y:18,opacity:0}} onMouseDown={event=>event.stopPropagation()}>
          <div className="modal-heading"><div><p className="eyebrow">{selectedRecipe.region.toUpperCase()} · {selectedRecipe.time} MIN</p><h3>{cookStep === null ? selectedRecipe.name : `Cooking · Step ${cookStep+1}`}</h3></div><button aria-label="Close recipe" onClick={()=>{setSelectedRecipe(null);setCookStep(null);}}><X size={20}/></button></div>
          {cookStep === null ? <>
            <div className="serving-control"><span>Servings</span><button onClick={()=>setServings(value=>Math.max(1,value-1))}><Minus size={14}/></button><b>{servings}</b><button onClick={()=>setServings(value=>value+1)}><Plus size={14}/></button></div>
            <h4>Ingredients</h4>
            <ul className="ingredient-list">{selectedRecipe.ingredients.map(ingredient=>{
              const needed=requiredIngredient(selectedRecipe,ingredient);
              const required=toBase(needed,ingredient.unit);
              const available=inventoryAmount(data.inventory,{...ingredient,quantity:needed});
              const fullyAvailable=available>=required.quantity;
              const percent=required.quantity>0?Math.floor(Math.min(1,available/required.quantity)*100):0;
              const hasUnconvertibleBatch=data.inventory.some(item=>item.quantity !== null
                && ingredientKey(item.name)===ingredientKey(ingredient.name)
                && toBase(item.quantity,item.unit).unit!==required.unit);
              const status=fullyAvailable?"available":percent>0?"partial":"missing";
              const availability=fullyAvailable?"Fully available":percent>0?`${percent}% available`:hasUnconvertibleBatch?"Recorded with incompatible units":"Missing";
              return <li key={ingredient.name}>
                <span>{ingredient.name}<small>Required {formatQuantity(needed)} {ingredient.unit} · Available {formatQuantity(available/required.factor)} {ingredient.unit}</small></span>
                <small className={status}>{availability}</small>
              </li>;
            })}</ul>
            <h4>Method</h4><ol className="method-list">{selectedRecipe.steps.map((step,index)=><li key={index}>{step}</li>)}</ol>
            <p className="safety-note">Check package instructions and safe food handling guidance. Recipe matching does not determine food safety.</p>
            <div className="cook-actions"><button className="secondary-button" onClick={()=>addRecipeShortages(selectedRecipe)}>Add missing items to list</button><button className="save-button" onClick={()=>setCookStep(0)}>Start cooking <ArrowRight size={17}/></button></div>
          </>:<>
            <div className="cook-instruction"><span>{selectedRecipe.steps[cookStep]}</span></div><div className="step-progress">{selectedRecipe.steps.map((_,i)=><span key={i} className={i<=cookStep?"done":""}/>)}</div>
            <div className="cook-actions"><button className="secondary-button" disabled={cookStep===0} onClick={()=>setCookStep(value=>Math.max(0,(value??0)-1))}>Previous</button>{cookStep<selectedRecipe.steps.length-1?<button className="save-button" onClick={()=>setCookStep(value=>(value??0)+1)}>Next step <ArrowRight size={17}/></button>:<button className="save-button" onClick={cookRecipe}>Finish & deduct ingredients <Check size={17}/></button>}</div>
          </>}
        </motion.div>
      </motion.div>}</AnimatePresence>
      <AnimatePresence>{selectedOnlineRecipe && <motion.div className="modal-backdrop" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} onMouseDown={() => setSelectedOnlineRecipe(null)}><motion.div className="modal recipe-modal online-recipe-modal" initial={{y:24,opacity:0}} animate={{y:0,opacity:1}} exit={{y:18,opacity:0}} onMouseDown={event => event.stopPropagation()}>
        <div className="modal-heading"><div><p className="eyebrow">{[selectedOnlineRecipe.cuisine, selectedOnlineRecipe.category, selectedOnlineRecipe.provider].filter(Boolean).join(" · ").toUpperCase()}</p><h3>{selectedOnlineRecipe.name}</h3></div><button aria-label="Close online recipe" onClick={() => setSelectedOnlineRecipe(null)}><X size={20}/></button></div>
        <p className="provider-attribution">Recipe and ingredient listing provided by <a href={selectedOnlineRecipe.attributionUrl} target="_blank" rel="noreferrer">{selectedOnlineRecipe.provider === "spoonacular" ? "Spoonacular" : selectedOnlineRecipe.provider === "google_search" ? "Original recipe source" : "TheMealDB"} <ExternalLink size={12}/></a>. Cooking time, servings and nutrition are shown only when provided by the source.</p>
        {(selectedOnlineRecipe.cookingMinutes || selectedOnlineRecipe.servings) && <p className="recipe-detail-meta">{[selectedOnlineRecipe.cookingMinutes ? `${selectedOnlineRecipe.cookingMinutes} min` : null, selectedOnlineRecipe.servings ? `${selectedOnlineRecipe.servings} servings` : null].filter(Boolean).join(" · ")}</p>}
        <h4>Ingredients as listed by the provider</h4><ul className="ingredient-list">{selectedOnlineRecipe.ingredients.map((ingredient, index) => <li key={`${ingredient.name}-${index}`}><span>{ingredient.name}</span><small>{ingredient.measure || "Amount not provided"}</small></li>)}</ul>
        <h4>Instructions</h4>{selectedOnlineRecipe.instructions.length ? <ol className="method-list">{selectedOnlineRecipe.instructions.map((step, index) => <li key={index}>{step}</li>)}</ol> : <p className="provider-attribution">The provider did not supply instructions for this result. Use the original recipe source if one is linked below.</p>}
        {selectedOnlineRecipe.sourceUrl && <a className="recipe-source-link" href={selectedOnlineRecipe.sourceUrl} target="_blank" rel="noreferrer">Open original recipe source <ExternalLink size={14}/></a>}
        <div className="cook-actions online-recipe-actions"><button className="secondary-button" onClick={() => addOnlineIngredientsToShopping(selectedOnlineRecipe)}><ShoppingBasket size={15}/> Add listed ingredients to shopping</button><button className="save-button" aria-pressed={data.favorites.includes(`${selectedOnlineRecipe.provider}:${selectedOnlineRecipe.id}`)} onClick={() => toggleFavorite(`${selectedOnlineRecipe.provider}:${selectedOnlineRecipe.id}`,onlineSavedRecipe(selectedOnlineRecipe))}><Heart size={15} fill={data.favorites.includes(`${selectedOnlineRecipe.provider}:${selectedOnlineRecipe.id}`) ? "currentColor" : "none"}/>{data.favorites.includes(`${selectedOnlineRecipe.provider}:${selectedOnlineRecipe.id}`) ? "Saved" : "Save recipe"}</button></div>
      </motion.div></motion.div>}</AnimatePresence>
      <AnimatePresence>{selectedSavedRecipe && <motion.div className="modal-backdrop" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} onMouseDown={() => setSelectedSavedRecipe(null)}><motion.div className="modal recipe-modal saved-recipe-modal" initial={{y:24,opacity:0}} animate={{y:0,opacity:1}} exit={{y:18,opacity:0}} onMouseDown={event => event.stopPropagation()}>
        <div className="modal-heading"><div><p className="eyebrow">{selectedSavedRecipe.kind === "published" ? `PUBLISHED · ${selectedSavedRecipe.provider}` : selectedSavedRecipe.kind === "ai_generated" ? "AI-GENERATED · NOT PUBLISHED" : selectedSavedRecipe.provider.toUpperCase()}</p><h3>{selectedSavedRecipe.title}</h3></div><button aria-label="Close saved recipe" onClick={() => setSelectedSavedRecipe(null)}><X size={20}/></button></div>
        {selectedSavedRecipe.description && <p className="panel-copy">{selectedSavedRecipe.description}</p>}
        {selectedSavedRecipe.sourceUrl && <p className="provider-attribution">Source: <a href={selectedSavedRecipe.sourceUrl} target="_blank" rel="noreferrer">{selectedSavedRecipe.provider} <ExternalLink size={12}/></a></p>}
        {selectedSavedRecipe.cookingMinutes && <p className="recipe-detail-meta">{selectedSavedRecipe.cookingMinutes} min{selectedSavedRecipe.servings ? ` · ${selectedSavedRecipe.servings} servings` : ""}</p>}
        <h4>Ingredients</h4><ul className="ingredient-list">{selectedSavedRecipe.ingredients.map((ingredient,index) => <li key={`${ingredient.name}-${index}`}><span>{ingredient.name}</span><small>{ingredient.amount || "Amount not provided"}</small></li>)}</ul>
        <h4>Instructions</h4>{selectedSavedRecipe.instructions.length ? <ol className="method-list">{selectedSavedRecipe.instructions.map((step,index) => <li key={index}>{step}</li>)}</ol> : <p className="provider-attribution">No cooking instructions were saved with this recipe.</p>}
        <div className="cook-actions online-recipe-actions"><button className="secondary-button" type="button" onClick={() => {setChatCook({recipe:selectedSavedRecipe,step:0});setSelectedSavedRecipe(null);}}><CookingPot size={15}/> Start cooking</button><button className="secondary-button" type="button" onClick={() => removeSavedRecipe(selectedSavedRecipe)}><Trash2 size={15}/> Remove</button></div>
      </motion.div></motion.div>}</AnimatePresence>
      <AnimatePresence>{chatCook && <motion.div className="modal-backdrop cook-step-backdrop" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} onMouseDown={() => setChatCook(null)}><motion.div className="modal cook-step-modal" initial={{y:24,opacity:0}} animate={{y:0,opacity:1}} exit={{y:18,opacity:0}} onMouseDown={event => event.stopPropagation()}>
        <div className="modal-heading"><div><p className="eyebrow">{chatCook.recipe.kind === "published" ? `SOURCE RECIPE · ${chatCook.recipe.provider}` : "SAVORA COOKING MODE"}</p><h3>{chatCook.recipe.title}</h3></div><button aria-label="Close cooking mode" onClick={() => setChatCook(null)}><X size={20}/></button></div>
        <p className="provider-attribution">Follow these saved instructions; quantities are listed below. Finishing this guide does not change your inventory.</p>
        <h4>Ingredients</h4><ul className="ingredient-list">{chatCook.recipe.ingredients.map((ingredient,index) => <li key={`${ingredient.name}-${index}`}><span>{ingredient.name}</span><small>{ingredient.amount || "Amount not provided"}</small></li>)}</ul>
        <div className="cook-instruction"><span>{chatCook.recipe.instructions[chatCook.step] ?? "No further instructions are available."}</span></div>
        <div className="step-progress">{chatCook.recipe.instructions.map((_,index) => <span key={index} className={index<=chatCook.step?"done":""}/>)}</div>
        <div className="cook-actions"><button className="secondary-button" type="button" disabled={chatCook.step===0} onClick={() => setChatCook(current => current ? {...current,step:Math.max(0,current.step-1)} : null)}>Previous</button>{chatCook.step < chatCook.recipe.instructions.length - 1 ? <button className="save-button" type="button" onClick={() => setChatCook(current => current ? {...current,step:current.step+1} : null)}>Next step <ArrowRight size={17}/></button> : <button className="save-button" type="button" onClick={() => {setChatCook(null);notify("Cooking guide finished. Inventory was not changed.");}}>Finish guide <Check size={17}/></button>}</div>
      </motion.div></motion.div>}</AnimatePresence>
      {chatOpen ? <section className="ai-chat-panel" aria-label="Savora AI chat"><header><div><span className="ai-chat-icon"><Bot size={17}/></span><div><strong>Savora AI</strong><small>Answers use your saved kitchen data</small></div></div><div><button type="button" aria-label="Clear conversation" title="Clear conversation" onClick={() => {setChatMessages([]);setChatError("");localStorage.removeItem(chatStorageKey);}}><Trash2 size={16}/></button><button type="button" aria-label="Close Savora AI" onClick={() => setChatOpen(false)}><X size={18}/></button></div></header>
        {!authenticated && <p className="ai-chat-signin">Sign in to a cloud account to use personalized AI. Your private chat history is stored only in this browser.</p>}
      <div className="ai-chat-messages" aria-live="polite">{!aiDataConsent ? <div className="ai-chat-consent panel"><strong>AI data-use notice</strong><p className="safety-note">When you use Savora AI, your messages and relevant kitchen details (inventory, expiry reminders, shopping list, grocery budget and saved dietary preferences) are sent to Google Gemini. When you generate a meal plan, the selected dates, meal categories, household size, meal preferences and declared allergies are also sent with that kitchen context. Google Search grounding may be used for published recipe discovery. Ingredient photos you choose are sent to Gemini for recognition; they are used only for that request and are not saved to your cloud account. Savora does not save chat history to your cloud account; it stays in this browser.</p><button className="primary-button" style={{width:"100%"}} type="button" onClick={() => {localStorage.setItem(aiConsentKey, AI_CONSENT_VERSION);setAiDataConsent(true);setChatError("");setRecipeGenerationError("");setGroundedSearchError("");setWeeklyPlanError("");setRecognitionError("");}}>I understand and continue</button></div> : !chatMessages.length && <div className="ai-chat-suggestions"><span>Try asking</span>{["What can I cook with my ingredients?", "What should I use before it expires?", "Help me plan a low-cost meal"].map(suggestion => <button type="button" key={suggestion} disabled={!authenticated || chatBusy} onClick={() => void sendChat(suggestion)}>{suggestion}</button>) } </div>}{chatMessages.map((message, index) => <article className={`ai-chat-message ${message.role}`} key={`${index}-${message.role}`}><span>{message.role === "user" ? "You" : "Savora AI"}</span><p>{message.text || (chatBusy ? "Thinking…" : "")}</p>{message.role === "assistant" && message.text && <div className="chat-recipe-actions">{message.recipeCard ? <div className="chat-recipe-card"><RecipeCard recipe={message.recipeCard} badge="AI-generated · Not published" details={[`${message.recipeCard.ingredients.length} ingredients`]} favorite={data.favorites.includes(message.recipeCard.id)} onView={() => setSelectedSavedRecipe(message.recipeCard!)} onFavorite={() => data.favorites.includes(message.recipeCard!.id) ? removeSavedRecipe(message.recipeCard!) : saveRecipeToLibrary(message.recipeCard!)}/><details><summary>Ingredients and cooking instructions</summary><h5>Ingredients</h5><ul className="ingredient-list">{message.recipeCard.ingredients.map((ingredient, ingredientIndex) => <li key={`${ingredient.name}-${ingredientIndex}`}><span>{ingredient.name}</span><small>{ingredient.amount}</small></li>)}</ul><h5>Instructions</h5><ol className="method-list">{message.recipeCard.instructions.map((step, stepIndex) => <li key={stepIndex}>{step}</li>)}</ol></details><div className="generated-recipe-actions"><button className="save-button" type="button" onClick={() => {setChatCook({recipe:message.recipeCard!,step:0});setChatOpen(true);}}>Start cooking</button></div></div> : <button className="create-chat-recipe" type="button" disabled={chatRecipeBusyIndex !== null} onClick={() => void createChatRecipeCard(index)}>{chatRecipeBusyIndex === index ? <><LoaderCircle className="spin" size={14}/> Preparing recipe card…</> : <><CookingPot size={14}/> Make a recipe card</>}</button>}</div>}</article>)}</div>
        {chatError && <p className="ai-chat-error" role="alert">{chatError}</p>}
        {chatMessages.some(message => message.role === "assistant" && message.text) && <div className="ai-chat-actions"><button type="button" onClick={() => {const answer = [...chatMessages].reverse().find(message => message.role === "assistant" && message.text)?.text;if (answer) void navigator.clipboard.writeText(answer).then(() => notify("Answer copied.")).catch(() => setChatError("Clipboard access was denied."));}}><Copy size={14}/> Copy latest answer</button><button type="button" disabled={chatBusy || !chatMessages.at(-2)?.text} onClick={() => {const question = chatMessages.at(-2)?.text;if (question) void sendChat(question, true);}}><RefreshCw size={14}/> Retry</button></div>}
        <form className="ai-chat-form" onSubmit={event => {event.preventDefault();void sendChat();}}><input aria-label="Message Savora AI" value={chatInput} onChange={event => setChatInput(event.target.value)} maxLength={2000} placeholder={!authenticated ? "Sign in to use Savora AI" : aiDataConsent ? "Ask about your kitchen…" : "Review the data-use notice above"} disabled={!authenticated || !aiDataConsent || chatBusy}/>{chatBusy ? <button type="button" aria-label="Stop response" onClick={stopChat}><X size={17}/></button> : <button type="submit" aria-label="Send message" disabled={!authenticated || !aiDataConsent || !chatInput.trim()}><Send size={17}/></button>}</form>
        <small className="ai-chat-privacy">AI may be inaccurate. Review food safety and confirm changes yourself. Chat history stays in this browser only.</small>
      </section> : <button className="ai-chat-launcher" type="button" onClick={() => setChatOpen(true)} aria-label="Open Savora AI"><Sparkles size={17}/> Ask Savora</button>}
      <AnimatePresence>{toast && <motion.div className="toast" initial={{y:18,opacity:0}} animate={{y:0,opacity:1}} exit={{opacity:0}}><Check size={16}/>{toast}</motion.div>}</AnimatePresence>
    </div>
  );
}

function EmptyState({ title, body, action, onClick }: {title:string;body:string;action?:string;onClick?:()=>void}) {
  return <div className="empty-state"><div className="empty-icon"><Leaf size={20}/></div><h4>{title}</h4><p>{body}</p>{action && onClick && <button className="soft-button" onClick={onClick}>{action} <ArrowRight size={15}/></button>}</div>;
}

function InventoryRow({ item, onEdit, onConsume, onRemove }: {item:InventoryItem;onEdit:()=>void;onConsume:()=>void;onRemove:()=>void}) {
  const reminderPassed = item.useBy && item.useBy < localDateKey(new Date());
  const pastEstimate = item.dateKind === "estimated_storage_reminder" && reminderPassed;
  const dateLabel = pastEstimate ? "Check freshness"
    : item.dateKind === "check_storage_conditions" && reminderPassed ? "Check storage"
      : item.dateKind === "check_package_label" && reminderPassed ? "Check package"
    : item.dateKind === "confirmed_package_date" ? "Confirmed package date"
      : item.dateKind === "estimated_storage_reminder" ? "Estimated reminder"
        : item.dateKind === "check_package_label" ? "Check package label"
          : item.dateKind === "check_storage_conditions" ? "Check storage conditions"
          : item.useBy || "Date unavailable";
  const quantityLabel = item.quantity === null ? "Quantity unknown" : `${item.quantity} ${item.unit}`;
  const purchasePriceLabel = item.receiptFingerprint && item.cost === null ? "Purchase price unknown" : "";
  const purchaseDetails = item.receiptFingerprint
    ? `Purchased ${item.purchaseDate || "date not printed"}${item.cost === null ? "" : ` · Receipt line amount ${item.cost.toFixed(2)}`}`
    : "";
  const referenceLabel = item.referenceDuration
    ? `Storage reference: ${item.referenceDuration}${item.referenceSource ? ` · ${item.referenceSource}` : ""}`
    : item.dateKind === "check_package_label" ? "Check the printed package date and storage instructions."
      : item.dateKind === "check_storage_conditions" ? "No compatible storage-duration reference is available."
        : "";
  return <article className="stock-row"><div className="food-thumb"><Leaf size={18}/></div><div className="stock-name"><strong>{item.name}</strong><span>{item.location} · {quantityLabel}{item.category ? ` · ${item.category}` : ""}{item.brand ? ` · ${item.brand}` : ""}</span>{(purchaseDetails || purchasePriceLabel || referenceLabel) && <details className="stock-details"><summary>Purchase & freshness details</summary>{purchaseDetails && <small>{purchaseDetails}</small>}{purchasePriceLabel && <small>{purchasePriceLabel}</small>}{referenceLabel && <small>{referenceLabel}</small>}</details>}</div><span className={`expiry ${pastEstimate ? "urgent" : ""}`} title={item.storageAssumptions || item.referenceSource || ""}>{dateLabel}{item.useBy ? ` · ${item.useBy}` : ""}</span><div className="qty-controls"><button aria-label={`Record one ${item.name} consumed`} title={item.quantity === null ? "Quantity is unknown; consumption cannot be deducted" : "Record consumption"} disabled={item.quantity === null} onClick={onConsume}><Minus size={14}/></button><button aria-label={`Edit ${item.name}`} title="Edit batch details" onClick={onEdit}><Edit3 size={14}/></button><button aria-label={`Remove ${item.name}`} title="Remove batch" onClick={onRemove}><Trash2 size={16}/></button></div></article>;
}
