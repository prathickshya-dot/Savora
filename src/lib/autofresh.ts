import foodKeeperData from "@/data/foodkeeper.json";

export type StorageLocation = "Fridge" | "Freezer" | "Pantry" | "Room temperature";
export type ReceiptDateKind = "confirmed_package_date" | "estimated_storage_reminder" | "check_package_label" | "check_storage_conditions" | "date_unavailable";
export type GroceryCategory = "Produce" | "Dairy" | "Grains" | "Protein" | "Bakery" | "Frozen" | "Pantry" | "Other";

type FoodKeeperProduct = {
  ID: number;
  Category: string;
  Name: string;
  Name_subtitle?: string | null;
  DOP_Freeze_Min?: number | null;
  DOP_Freeze_Max?: number | null;
  DOP_Freeze_Metric?: string | null;
  DOP_Pantry_Min?: number | null;
  DOP_Pantry_Max?: number | null;
  DOP_Pantry_Metric?: string | null;
  DOP_Refrigerate_Min?: number | null;
  DOP_Refrigerate_Max?: number | null;
  DOP_Refrigerate_Metric?: string | null;
};

type FoodKeeperFile = {
  source: string;
  version: number;
  modified: string;
  products: Record<string, FoodKeeperProduct>;
};

export type FoodStorageReference = {
  id: string;
  name: string;
  sourceName: string;
  category: GroceryCategory;
  location: StorageLocation;
  durationMin: number;
  durationMax: number;
  durationUnit: string;
  source: string;
  sourceUrl: string;
};

export type ReminderSuggestion = {
  date: string;
  kind: ReceiptDateKind;
  duration: string;
  source: string;
  referenceId: string;
  sourceUrl: string;
  assumptions: string;
};

export type ParsedReceiptLine = {
  sourceLine: string;
  name: string;
  quantity: number | null;
  unit: string;
  packageSize: string;
  price: number | null;
  category: GroceryCategory;
  unitPrice: number | null;
  confidence: "high" | "medium" | "low";
};

export type ReceiptTotals = {
  currency: string;
  subtotal: number | null;
  discounts: number | null;
  taxes: number | null;
  roundOff: number | null;
  total: number | null;
};

export type ReceiptReconciliation = {
  lineAmountTotal: number | null;
  printedTotal: number | null;
  difference: number | null;
  reconciled: boolean | null;
  itemCount: number;
};

const foodKeeper = foodKeeperData as FoodKeeperFile;
const products = Object.values(foodKeeper.products);

type IngredientAlias = {
  name: string;
  referenceName: string;
  category: GroceryCategory;
  aliases: string[];
};

const ingredientAliases: IngredientAlias[] = [
  { name: "Milk", referenceName: "Milk", category: "Dairy", aliases: ["milk", "arokya full cream", "mlk", "toned milk", "toned mlk", "full cream milk", "pasteurized milk", "paal", "pāl", "doodh", "दूध", "பால்"] },
  { name: "Eggs", referenceName: "Eggs", category: "Dairy", aliases: ["egg", "eggs", "anda", "ande", "muttai", "அண்டை", "முட்டை", "अंडा", "अंडे"] },
  { name: "Rice", referenceName: "Rice", category: "Grains", aliases: ["rice", "basmati", "sona masoori", "arisi", "chawal", "akki", "biyyam", "அரிசி", "चावल"] },
  { name: "Tomato", referenceName: "Tomatoes", category: "Produce", aliases: ["tomato", "tomatoes", "tom", "tamatar", "thakkali", "தக்காளி", "टमाटर"] },
  { name: "Potato", referenceName: "Potatoes", category: "Produce", aliases: ["potato", "potatoes", "aloo", "urulai kizhangu", "உருளைக்கிழங்கு", "आलू"] },
  { name: "Onion", referenceName: "Onions", category: "Produce", aliases: ["onion", "onions", "pyaaz", "pyaz", "vengayam", "வெங்காயம்", "प्याज"] },
  { name: "Apple", referenceName: "Apples", category: "Produce", aliases: ["apple", "apples", "seb", "सेब"] },
  { name: "Banana", referenceName: "Bananas", category: "Produce", aliases: ["banana", "bananas", "kela", "vaazhaipazham", "केला"] },
  { name: "Citrus fruit", referenceName: "Citrus fruit", category: "Produce", aliases: ["lemon", "lime", "orange", "grapefruit", "tangerine", "clementine", "nimbu", "निंबू"] },
  { name: "Cucumber", referenceName: "Cucumbers", category: "Produce", aliases: ["cucumber", "cucumbers", "kheera", "vellarikkai", "வெள்ளரிக்காய்", "खीरा"] },
  { name: "Carrot", referenceName: "Carrots, parsnips", category: "Produce", aliases: ["carrot", "carrots", "gajar", "गाजर"] },
  { name: "Eggplant", referenceName: "Eggplant", category: "Produce", aliases: ["eggplant", "aubergine", "brinjal", "kathirikai", "கத்திரிக்காய்", "बैंगन"] },
  { name: "Okra", referenceName: "Okra", category: "Produce", aliases: ["okra", "bhindi", "vendakkai", "வெண்டைக்காய்", "भिंडी"] },
  { name: "Ginger", referenceName: "Ginger root", category: "Produce", aliases: ["ginger", "adrak", "inji", "இஞ்சி", "अदरक"] },
  { name: "Garlic", referenceName: "Garlic", category: "Produce", aliases: ["garlic", "lasun", "poondu", "பூண்டு", "लहसुन"] },
  { name: "Coriander leaves", referenceName: "Cilantro", category: "Produce", aliases: ["cilantro", "coriander leaves", "fresh coriander", "dhania leaves", "kothamalli", "malli", "கொத்தமல்லி"] },
  { name: "Yogurt", referenceName: "Yogurt", category: "Dairy", aliases: ["curd", "dahi", "thayir", "yogurt", "yoghurt", "தயிர்", "दही"] },
  { name: "Paneer", referenceName: "Paneer", category: "Dairy", aliases: ["paneer", "பனீர்"] },
  { name: "Whole wheat flour", referenceName: "Whole wheat flour", category: "Grains", aliases: ["atta", "whole wheat flour", "கோதுமை மாவு", "आटा"] },
  { name: "Semolina", referenceName: "Semolina", category: "Grains", aliases: ["rava", "sooji", "semolina", "ரவை", "सूजी"] },
  { name: "Pigeon peas (toor dal)", referenceName: "Pigeon peas", category: "Grains", aliases: ["toor dal", "arhar dal", "pigeon peas", "துவரம் பருப்பு"] },
  { name: "Black gram (urad dal)", referenceName: "Black gram", category: "Grains", aliases: ["urad dal", "black gram", "உளுந்து"] },
  { name: "Mung beans", referenceName: "Mung bean", category: "Grains", aliases: ["moong dal", "mung dal", "mung beans", "மூங்கில் பருப்பு"] },
  { name: "Split chickpeas (chana dal)", referenceName: "Split chickpeas", category: "Grains", aliases: ["chana dal", "split chickpeas", "கடலை பருப்பு"] },
  { name: "Cumin", referenceName: "Cumin", category: "Pantry", aliases: ["cumin", "jeera", "சீரகம்", "जीरा"] },
  { name: "Ground spices", referenceName: "Spice/spices", category: "Pantry", aliases: ["ground spices", "ground spice", "masala powder", "dhania powder", "coriander powder", "haldi powder", "turmeric powder", "மசாலா தூள்"] },
  { name: "Chili powder", referenceName: "Chili powder", category: "Pantry", aliases: ["chili powder", "chilli powder", "lal mirch powder", "மிளகாய் தூள்"] },
  { name: "Chicken", referenceName: "Chicken parts", category: "Protein", aliases: ["chicken", "chicken breast", "chicken thigh", "chicken legs", "கோழி"] },
  { name: "Pasta", referenceName: "Pasta", category: "Grains", aliases: ["pasta", "dry pasta", "macaroni", "penne", "spaghetti"] },
  { name: "Bread", referenceName: "Commercial bread products", category: "Bakery", aliases: ["bread", "loaf bread", "sandwich bread", "bread rolls", "burger buns"] },
  { name: "Sweet potato", referenceName: "Yams/sweet potatoes", category: "Produce", aliases: ["sweet potato", "sweet potatoes", "shakarkandi"] },
  { name: "Biscuits", referenceName: "Biscuits", category: "Pantry", aliases: ["biscuit", "biscuits", "cookie", "cookies"] },
  { name: "Black pepper", referenceName: "Black pepper", category: "Pantry", aliases: ["black pepper", "pepper powder"] },
  { name: "Coriander", referenceName: "Coriander", category: "Pantry", aliases: ["dhania", "daniya", "धनिया"] },
  { name: "Cheese", referenceName: "Cheese", category: "Dairy", aliases: ["cheese", "cheddar", "swiss cheese", "parmesan", "brie", "goat cheese"] },
  { name: "Cottage cheese", referenceName: "Cottage cheese", category: "Dairy", aliases: ["cottage cheese"] },
  { name: "Cream cheese", referenceName: "Cream cheese", category: "Dairy", aliases: ["cream cheese"] },
  { name: "Sour cream", referenceName: "Sour cream", category: "Dairy", aliases: ["sour cream"] },
  { name: "Refined wheat flour", referenceName: "Flour", category: "Pantry", aliases: ["maida", "white flour", "all purpose flour", "plain flour"] },
  { name: "Olive or vegetable oil", referenceName: "Oils", category: "Pantry", aliases: ["olive oil", "vegetable oil", "cooking oil", "sunflower oil"] },
  { name: "Peanut butter", referenceName: "Peanut butter", category: "Pantry", aliases: ["peanut butter"] },
  { name: "Honey", referenceName: "Honey", category: "Pantry", aliases: ["honey"] },
  { name: "Tomato paste", referenceName: "Tomato paste", category: "Pantry", aliases: ["tomato paste"] },
  { name: "Ketchup", referenceName: "Ketchup, cocktail, or chili sauce", category: "Pantry", aliases: ["ketchup", "tomato ketchup"] },
  { name: "Mustard", referenceName: "Mustard", category: "Pantry", aliases: ["mustard", "mustard sauce"] },
  { name: "Soy sauce", referenceName: "Soy sauce or teriyaki sauce", category: "Pantry", aliases: ["soy sauce", "teriyaki sauce"] },
  { name: "Hot sauce", referenceName: "Hot sauce", category: "Pantry", aliases: ["hot sauce"] },
  { name: "Chia seeds", referenceName: "Chia seeds", category: "Pantry", aliases: ["chia", "chia seeds"] },
  { name: "Almonds", referenceName: "Almonds", category: "Pantry", aliases: ["almond", "almonds", "badam", "बादाम"] },
  { name: "Walnuts", referenceName: "Walnuts", category: "Pantry", aliases: ["walnut", "walnuts", "अखरोट"] },
  { name: "Grapes", referenceName: "Grapes", category: "Produce", aliases: ["grape", "grapes", "திராட்சை", "अंगूर"] },
  { name: "Broccoli", referenceName: "Broccoli and broccoli raab (rapini)", category: "Produce", aliases: ["broccoli"] },
  { name: "Mushrooms", referenceName: "Mushrooms", category: "Produce", aliases: ["mushroom", "mushrooms"] },
  { name: "Bell pepper", referenceName: "Peppers", category: "Produce", aliases: ["bell pepper", "capsicum", "குடைமிளகாய்", "शिमला मिर्च"] },
  { name: "Oats", referenceName: "Cereal", category: "Pantry", aliases: ["oats", "oatmeal"] },
  { name: "Canola oil", referenceName: "Canola oil", category: "Pantry", aliases: ["canola oil", "rapeseed oil"] },
  { name: "Sesame oil", referenceName: "Sesame oil", category: "Pantry", aliases: ["sesame oil", "gingelly oil", "til oil"] },
  { name: "Table salt", referenceName: "Salt", category: "Pantry", aliases: ["salt", "table salt", "iodized salt"] },
  { name: "Dried herbs", referenceName: "Herbs", category: "Pantry", aliases: ["dried herbs", "dried herb"] },
  { name: "Seasoning blends", referenceName: "Seasoning blends", category: "Pantry", aliases: ["seasoning blend", "seasoning blends"] },
  { name: "Baking powder", referenceName: "Baking powder", category: "Pantry", aliases: ["baking powder"] },
  { name: "Baking soda", referenceName: "Baking soda", category: "Pantry", aliases: ["baking soda"] },
];

const foodKeeperCategoryMap: Array<[RegExp, GroceryCategory]> = [
  [/produce|fresh fruit|fresh vegetable/i, "Produce"],
  [/dairy|egg/i, "Dairy"],
  [/meat|poultry|seafood|vegetarian proteins/i, "Protein"],
  [/grain|bean|pasta/i, "Grains"],
  [/baked goods\s*\/\s*bakery|baked goods\s*\/\s*refrigerated dough|bakery/i, "Bakery"],
  [/baked goods\s*\/\s*baking and cooking|shelf stable|condiment|sauce|beverage/i, "Pantry"],
  [/frozen/i, "Frozen"],
];

function normalizeFoodName(value: string) {
  return value.normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
}

function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function stripPackageDetails(value: string, brand = "") {
  let result = value.replace(/\b\d+(?:[.,]\d+)?\s*(?:kg|kgs|g|gm|gms|gram|grams|ml|l|litre|liter|litres|liters|pack|pcs|pieces|piece|count|ct)\b/gi, " ")
    .replace(/\b\d+\s*[x×]\s*/gi, " ")
    .replace(/\b(?:qty|quantity)\s*[:#-]?\s*\d+(?:[.,]\d+)?\b/gi, " ")
    .replace(/\s+/g, " ").trim();
  const brandName = normalizeFoodName(brand);
  const normalized = normalizeFoodName(result);
  if (brandName && (normalized === brandName || normalized.startsWith(`${brandName} `))) {
    result = normalized.slice(brandName.length).trim();
  }
  return result.replace(/\s+/g, " ").trim();
}

function aliasMatches(query: string, alias: string) {
  if (query === alias) return true;
  if (query.endsWith(` ${alias}`)) return true;
  if (query.startsWith(`${alias} `)) return true;
  return false;
}

function aliasVariantBlocked(query: string, canonicalName: string) {
  if (canonicalName === "Milk" && /\b(chocolate|powder|condensed|evaporated|biscuit|cookie|candy|cake)\b/.test(query)) return true;
  if (canonicalName === "Rice" && /\b(cooked|leftover|ready to eat)\b/.test(query)) return true;
  if (canonicalName === "Chicken" && /\b(cooked|frozen|ready to eat)\b/.test(query)) return true;
  if (canonicalName === "Eggs" && /\b(cooked|boiled|powder)\b/.test(query)) return true;
  if (canonicalName === "Pasta" && /\b(cooked|fresh|refrigerated)\b/.test(query)) return true;
  if (/\b(opened|cooked|prepared|ready to eat)\b/.test(query)) return true;
  return false;
}

export function normalizeGroceryName(value: string, brand = "") {
  const cleaned = stripPackageDetails(value, brand).replace(/\bmlk\b/gi, "milk").replace(/\btom\b/gi, "tomato").trim();
  const query = normalizeFoodName(cleaned);
  const aliases = [...ingredientAliases].sort((a, b) => Math.max(...b.aliases.map(alias => normalizeFoodName(alias).length))
    - Math.max(...a.aliases.map(alias => normalizeFoodName(alias).length)));
  const match = aliases.find(entry => !aliasVariantBlocked(query, entry.name)
    && entry.aliases.some(alias => aliasMatches(query, normalizeFoodName(alias))));
  if (match) {
    const descriptors = ["uht", "shelf stable", "pasteurized", "toned", "full cream", "skimmed", "low fat"];
    const descriptor = descriptors.find(item => query.includes(item));
    const name = descriptor ? `${descriptor[0].toUpperCase()}${descriptor.slice(1)} ${match.name.toLowerCase()}` : match.name;
    return { name, referenceName: match.referenceName, category: match.category, matched: true };
  }
  const name = cleaned.replace(/\b[a-z]/g, character => character.toUpperCase());
  return { name: name || value.trim(), referenceName: cleaned, category: "Other" as GroceryCategory, matched: false };
}

function categoryFromReference(value: string): GroceryCategory {
  return foodKeeperCategoryMap.find(([pattern]) => pattern.test(value))?.[1] ?? "Other";
}

export function getFoodKeeperMetadata() {
  return { source: foodKeeper.source, version: foodKeeper.version, modified: foodKeeper.modified, productCount: products.length };
}

export function getFoodKeeperProductById(referenceId: string): FoodKeeperProduct | null {
  const match = /^foodkeeper:(\d+)$/.exec(referenceId);
  if (!match) return null;
  const id = Number(match[1]);
  return products.find(product => product.ID === id) ?? null;
}

export function isFoodKeeperReferenceCompatible(name: string, product: FoodKeeperProduct | null): product is FoodKeeperProduct {
  if (!product) return false;
  const query = normalizeFoodName(name);
  if (/\b(opened|cooked|prepared|ready to eat)\b/.test(query)) return false;
  if (product.Name === "Mung bean" && /\bsprout/i.test(product.Name_subtitle ?? "") && !/\bsprout/.test(query)) return false;
  if (/^bagged greens$/i.test(product.Name) && !/\b(bagged|prewashed|ready to eat)\b/.test(query)) return false;
  if (/^biscuits$/i.test(product.Name) && !/\b(refrigerated|dough)\b/.test(query)) return false;
  if (/^cumin$/i.test(product.Name) && !/\b(ground|powder)\b/.test(query)) return false;
  if (/^fruits, dried$/i.test(product.Name) && !/\b(dried|dehydrated)\b/.test(query)) return false;
  if (/^roasted nuts/i.test(product.Name) && !/\b(roasted)\b/.test(query)) return false;
  if (/^pasta$/i.test(product.Name) && /\b(fresh|refrigerated|cooked)\b/.test(query)) return false;
  if (/^ground turkey or chicken$/i.test(product.Name) && !/\b(ground|mince|minced)\b/.test(query)) return false;
  if (/^milk$/i.test(product.Name) && /\b(uht|shelf stable|long life|powder|condensed|evaporated|biscuit|cookie|candy|cake)\b/.test(query)) return false;
  return true;
}

export function findFoodKeeperMatch(name: string, category?: string): FoodKeeperProduct | null {
  const normalized = normalizeGroceryName(name);
  const query = normalizeFoodName(normalized.referenceName);
  const originalQuery = normalizeFoodName(name);
  if (/\b(?:fruit|orange|lemon|banana|apple|mango)\s+powder\b/.test(originalQuery)) return null;
  if (!query) return null;
  if (/\b(opened|cooked|prepared|ready to eat)\b/.test(originalQuery)) return null;
  if (normalized.name.toLowerCase().includes("uht") && normalized.category === "Dairy") return null;
  if (normalized.category === "Dairy" && /\b(chocolate|powder|condensed|evaporated)\b/.test(originalQuery)) return null;
  if (normalized.category === "Grains" && /\b(cooked|leftover|ready to eat)\b/.test(originalQuery)) return null;
  if (normalized.category === "Protein" && /\b(frozen|cooked|ready to eat)\b/.test(originalQuery)) return null;
  if (normalized.category === "Dairy" && /\b(boiled|cooked|powder)\b/.test(originalQuery) && /\begg|milk\b/.test(originalQuery)) return null;
  if (normalized.referenceName === "Cumin" && !/\b(ground|powder)\b/.test(originalQuery)) return null;
  const candidates = products.flatMap(product => {
    if (product.Name === "Mung bean" && /\bsprout/i.test(product.Name_subtitle ?? "") && !/\bsprout/i.test(originalQuery)) return [];
    if (!isFoodKeeperReferenceCompatible(name, product)) return [];
    const productName = normalizeFoodName(product.Name);
    const choices = [productName, normalizeFoodName(`${product.Name} ${product.Name_subtitle ?? ""}`),
      ...ingredientAliases.filter(entry => entry.referenceName === product.Name).flatMap(entry => entry.aliases.map(normalizeFoodName))];
    if (product.Name === "Biscuits" && !/\b(refrigerated|dough)\b/.test(originalQuery)) return [];
    const mappedCategory = categoryFromReference(product.Category);
    const eggCategoryOverlap = category === "Protein" && mappedCategory === "Dairy" && /\begg/i.test(product.Name);
    const categoryMatchesNormalizedName = normalized.category !== "Other" && mappedCategory === normalized.category;
    if (category && category !== "Other" && mappedCategory !== category && !eggCategoryOverlap && !categoryMatchesNormalizedName) return [];
    const exact = choices.some(choice => choice && query === choice);
    if (exact) return [{ product, score: 10 }];
    const paddedQuery = ` ${query} `;
    const matchedChoice = choices.find(choice => choice && paddedQuery.includes(` ${choice} `));
    if (matchedChoice) return [{ product, score: 6 + matchedChoice.length / 100 }];
    return [];
  }).sort((a, b) => b.score - a.score);
  return candidates[0]?.product ?? null;
}

function durationFields(location: StorageLocation) {
  if (location === "Fridge") return ["DOP_Refrigerate_Min", "DOP_Refrigerate_Max", "DOP_Refrigerate_Metric"] as const;
  if (location === "Freezer") return ["DOP_Freeze_Min", "DOP_Freeze_Max", "DOP_Freeze_Metric"] as const;
  if (location === "Pantry" || location === "Room temperature") return ["DOP_Pantry_Min", "DOP_Pantry_Max", "DOP_Pantry_Metric"] as const;
  return null;
}

export function suggestStorage(product: FoodKeeperProduct | null, category: GroceryCategory, preferred?: string): StorageLocation {
  const allowed: StorageLocation[] = ["Fridge", "Freezer", "Pantry", "Room temperature"];
  const preferredLocation = allowed.find(item => preferred?.toLowerCase().includes(item.toLowerCase()));
  if (preferredLocation && product && getStorageReference(product, preferredLocation)) return preferredLocation;
  if (product && /^(onions|potatoes|garlic|ginger root)$/i.test(product.Name)) {
    if (getStorageReference(product, "Pantry")) return "Pantry";
  }
  if (product && /^(rice|flour|spice\/spices|cumin|chili powder|commercial bread products|pasta)$/i.test(product.Name)) {
    if (getStorageReference(product, "Pantry")) return "Pantry";
  }
  if (category === "Frozen") return "Freezer";
  if (category === "Dairy" || category === "Protein" || category === "Produce") return "Fridge";
  if (category === "Bakery" || category === "Grains" || category === "Pantry") return "Pantry";
  return preferredLocation ?? "Pantry";
}

export function getStorageReference(product: FoodKeeperProduct | null, location: StorageLocation): FoodStorageReference | null {
  if (!product) return null;
  const fields = durationFields(location);
  if (!fields) return null;
  const [minField, maxField, unitField] = fields;
  const min = product[minField];
  const max = product[maxField];
  const unit = product[unitField];
  if (typeof min !== "number" || typeof max !== "number" || typeof unit !== "string" || !/^(days?|weeks?|months?|years?)$/i.test(unit)) return null;
  return {
    id: `foodkeeper:${product.ID}`,
    name: product.Name,
    sourceName: product.Name_subtitle ?? "",
    category: categoryFromReference(product.Category),
    location,
    durationMin: min,
    durationMax: max,
    durationUnit: unit,
    source: "USDA FSIS FoodKeeper",
    sourceUrl: "https://catalog.data.gov/dataset/fsis-foodkeeper-data",
  };
}

function referenceDuration(reference: FoodStorageReference) {
  return `${reference.durationMin}–${reference.durationMax} ${reference.durationUnit.toLowerCase()}`;
}

function addDuration(start: Date, amount: number, unit: string): Date {
  const result = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  if (/^day/i.test(unit)) result.setDate(result.getDate() + amount);
  else if (/^week/i.test(unit)) result.setDate(result.getDate() + amount * 7);
  else if (/^month/i.test(unit) || /^year/i.test(unit)) {
    const months = /^year/i.test(unit) ? amount * 12 : amount;
    const targetFirst = new Date(result.getFullYear(), result.getMonth() + months, 1);
    const lastDay = new Date(targetFirst.getFullYear(), targetFirst.getMonth() + 1, 0).getDate();
    result.setFullYear(targetFirst.getFullYear(), targetFirst.getMonth(), Math.min(result.getDate(), lastDay));
  }
  return result;
}

export function createReminderSuggestion(options: {
  purchaseDate: string;
  actualPackageDate?: string;
  product: FoodKeeperProduct | null;
  location: StorageLocation;
  packaged?: boolean;
  category?: GroceryCategory;
}): ReminderSuggestion {
  const { purchaseDate, actualPackageDate = "", product, location, packaged = false, category = "Other" } = options;
  const reminderBase = isValidIsoDate(purchaseDate) ? purchaseDate : dateKey(new Date());
  const checkReminder = (kind: "check_package_label" | "check_storage_conditions", source = "", referenceId = "", sourceUrl = "", assumptions = ""): ReminderSuggestion => {
    const daysUntilCheck = kind === "check_package_label" ? 0 : 3;
    const [year, month, day] = reminderBase.split("-").map(Number);
    const reminder = addDuration(new Date(year, month - 1, day), daysUntilCheck, "Days");
    const date = `${reminder.getFullYear()}-${String(reminder.getMonth() + 1).padStart(2, "0")}-${String(reminder.getDate()).padStart(2, "0")}`;
    return {
      date: kind === "check_package_label" ? "" : date,
      kind,
      duration: getStorageReference(product, location) ? referenceDuration(getStorageReference(product, location)!) : "",
      source: source || "Savora check-reminder policy",
      referenceId,
      sourceUrl,
      assumptions: `${assumptions ? `${assumptions} ` : ""}This is not an expiry or safety prediction. ${kind === "check_package_label" ? "The exact date depends on the printed package label; no expiry date is inferred." : "Check storage conditions and update the reminder."}`,
    };
  };
  if (actualPackageDate && isValidIsoDate(actualPackageDate)) {
    return { date: actualPackageDate, kind: "confirmed_package_date", duration: "", source: "Printed package date (receipt)", referenceId: "receipt:package-date", sourceUrl: "", assumptions: "Explicitly detected on the receipt; verify it is the correct item's date." };
  }
  if (product && /meat|poultry|seafood/i.test(product.Category)) {
    return checkReminder("check_package_label", "USDA FSIS FoodKeeper", `foodkeeper:${product.ID}`,
      "https://catalog.data.gov/dataset/fsis-foodkeeper-data",
      "Highly perishable food: use the package's printed date and storage instructions; no purchase-based shelf-life is substituted.");
  }
  const reference = getStorageReference(product, location);
  if (!isValidIsoDate(purchaseDate) || !reference) {
    const kind = packaged || category === "Dairy" || category === "Protein"
      || (product && /dairy|meat|poultry|seafood/i.test(product.Category))
      ? "check_package_label"
      : category === "Produce" ? "check_storage_conditions" : "check_package_label";
    return checkReminder(kind, reference?.source ?? "", reference?.id ?? "", reference?.sourceUrl ?? "");
  }
  const [year, month, day] = purchaseDate.split("-").map(Number);
  const reminder = addDuration(new Date(year, month - 1, day), reference.durationMin, reference.durationUnit);
  const duration = referenceDuration(reference);
  const storageCondition = location === "Room temperature" ? "room temperature (FoodKeeper pantry reference)" : location.toLowerCase();
  return {
    date: `${reminder.getFullYear()}-${String(reminder.getMonth() + 1).padStart(2, "0")}-${String(reminder.getDate()).padStart(2, "0")}`,
    kind: "estimated_storage_reminder",
    duration,
    source: reference.source,
    referenceId: reference.id,
    sourceUrl: reference.sourceUrl,
    assumptions: `Conservative reminder uses the lower end of the FoodKeeper date-of-purchase range (${duration}) from purchase date; assumes unopened, correctly stored at ${storageCondition}. This is not a package expiry date or food-safety guarantee.`,
  };
}

export function categorizeReceiptItem(name: string, suggestedCategory?: string): GroceryCategory {
  if (/\b(?:fruit|orange|lemon|banana|apple|mango)\s+powder\b/i.test(name)) return "Pantry";
  const normalized = normalizeGroceryName(name);
  if (normalized.matched) return normalized.category;
  const text = normalizeFoodName(name);
  if (/\b(chocolate|cocoa|candy|sweets?)\b/.test(text)) return suggestedCategory === "Dairy" ? "Dairy" : "Pantry";
  let guessed: GroceryCategory = "Other";
  if (/\b(milk|doodh|paal|curd|dahi|thayir|yogurt|yoghurt|cheese|butter|paneer|cream)\b/.test(text)) guessed = "Dairy";
  else if (/\b(egg|eggs|anda|muttai|chicken|meat|fish|prawn|shrimp|mutton|beef|pork)\b/.test(text)) guessed = "Protein";
  else if (/\b(rice|arisi|chawal|akki|biyyam|dal|daal|lentil|bean|pulse|flour|atta|pasta|noodle|wheat|rava|sooji)\b/.test(text)) guessed = "Grains";
  else if (/\b(bread|bun|biscuit|cookie|cake|pastry)\b/.test(text)) guessed = "Bakery";
  else if (/\b(apple|seb|banana|kela|orange|mango|grape|fruit|tomato|tamatar|thakkali|potato|aloo|onion|pyaaz|pyaz|vengayam|carrot|gajar|spinach|palak|vegetable|cucumber|kheera|vellarikkai|brinjal|baingan|okra|bhindi|greens|gobi|cauliflower|cabbage|adrak|inji|garlic|lasun|poondu)\b/.test(text)) guessed = "Produce";
  else if (/\b(frozen)\b/.test(text)) guessed = "Frozen";
  else if (/\b(spice|masala|oil|sauce|salt|sugar|tea|coffee|cereal|snack|chips)\b/.test(text)) guessed = "Pantry";
  const reference = findFoodKeeperMatch(normalized.referenceName || name, guessed);
  if (reference) return categoryFromReference(reference.Category);
  if (suggestedCategory && ["Produce", "Dairy", "Grains", "Protein", "Bakery", "Frozen", "Pantry"].includes(suggestedCategory)) {
    return suggestedCategory as GroceryCategory;
  }
  if (guessed !== "Other") return guessed;
  return "Other";
}

export function searchFoodKeeperReferences(query: string, limit = 12): FoodKeeperProduct[] {
  const normalizedQuery = normalizeFoodName(normalizeGroceryName(query).referenceName);
  if (!normalizedQuery) return [];
  return products.filter(product => {
    const name = normalizeFoodName(product.Name);
    const subtitle = normalizeFoodName(product.Name_subtitle ?? "");
    return name.includes(normalizedQuery)
      || (subtitle.includes(normalizedQuery) && !subtitle.includes(`without ${normalizedQuery}`));
  })
    .slice(0, Math.max(1, Math.min(limit, 40)));
}

export function parseIndianReceiptDate(text: string): string {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const transactionLabel = /\b(invoice|bill|purchase|transaction|receipt)\s*(?:date|dt\.?)\b|\bdate\s*(?:of\s*)?(?:purchase|transaction)\b|\bdated\b/i;
  const nonPurchaseLabel = /\b(expir(?:y|es|ation)|best\s*before|use\s*by|use\s*before|manufactur(?:ed|ing)|mfg)\b/i;
  const indianFormatEvidence = /₹|\binr\b|\bgst(?:in|n)\b|\bcgst\b|\bsgst\b|\b(?:pin|pincode)\b/i.test(text);
  const parseLine = (line: string) => {
    const iso = line.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
    if (iso) return validDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    const numeric = line.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/);
    if (numeric) {
      const year = Number(numeric[3]) < 100 ? 2000 + Number(numeric[3]) : Number(numeric[3]);
      const first = Number(numeric[1]);
      const second = Number(numeric[2]);
      if (first > 12) return validDate(year, second, first);
      if (second > 12) return validDate(year, first, second);
      if (indianFormatEvidence) return validDate(year, second, first);
      return "";
    }
    const named = line.match(/\b(\d{1,2})\s*[-/ ]\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[,]?\s*[-/ ]\s*(20\d{2})\b/i);
    if (!named) return "";
    const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
    return validDate(Number(named[3]), months.indexOf(named[2].toLowerCase()) + 1, Number(named[1]));
  };
  const headerEnd = lines.findIndex(isReceiptItemHeader);
  const headerLines = headerEnd >= 0 ? lines.slice(0, headerEnd) : lines.slice(0, 15);
  const labelledDates = headerLines.filter(line => (transactionLabel.test(line) || /\bdate\s*[:=-]/i.test(line)) && !nonPurchaseLabel.test(line))
    .map(parseLine).filter(Boolean);
  if (labelledDates.length === 1) return labelledDates[0];
  if (labelledDates.length > 1 && new Set(labelledDates).size === 1) return labelledDates[0];
  if (labelledDates.length > 0) return "";
  const unlabelledDates = lines.flatMap((line, index) => {
    if (index > 4 || nonPurchaseLabel.test(line)) return [];
    const date = parseLine(line);
    return date ? [date] : [];
  });
  if (unlabelledDates.length === 1) return unlabelledDates[0];
  if (unlabelledDates.length > 1 && new Set(unlabelledDates).size === 1) return unlabelledDates[0];
  return "";
}

function validDate(year: number, month: number, day: number): string {
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return "";
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function isValidIsoDate(value: string) {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return Boolean(match && validDate(Number(match[1]), Number(match[2]), Number(match[3])) === value);
}

export function parseReceiptLines(text: string): ParsedReceiptLine[] {
  const rows: ParsedReceiptLine[] = [];
  const lines = text.split(/\r?\n/);
  const headerIndex = lines.findIndex(isReceiptItemHeader);
  const hasSerial = headerIndex >= 0 && /^(?:sn|s\.?\s*no\.?|sr\.?\s*no\.?|serial)\b/i.test(lines[headerIndex].trim());
  const hasMrp = headerIndex >= 0 && /\bmrp\b/i.test(lines[headerIndex]);
  const start = headerIndex >= 0 ? headerIndex + 1 : 0;
  for (const sourceLine of lines.slice(start)) {
    if (isReceiptFooter(sourceLine) && rows.length > 0) break;
    const line = sourceLine.replace(/\s+/g, " ").trim();
    if (line.length < 3 || isReceiptNonProductLine(line)) continue;

    let description = hasSerial ? line.replace(/^\d+\s+/, "") : line;
    let quantity: number | null = null;
    let unit = "item";
    let unitPrice: number | null = null;
    let price: number | null = null;
    let explicitQuantity = false;
    let confidence: ParsedReceiptLine["confidence"] = "low";

    // Four numeric columns: quantity, MRP, actual unit price, amount.
    const mrpColumns = hasMrp ? description.match(/^(.+?)(?:\s+|(?<=[A-Za-z]))(\d+(?:[.,]\d+)?)\s+(\d[\d,]*(?:\.\d{1,3})?)\s*(\d[\d,]*\.\d{2})\s+(\d[\d,]*(?:\.\d{1,2})?)$/i) : null;
    const weightedColumns = description.match(
      /^(.+?)\s+(\d+(?:[.,]\d+)?)\s*(kg|kgs|kilo(?:gram)?s?|g|gm|grams?|l|lit(?:er|re)s?|ml)\s+(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)\s+(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)$/i,
    );
    const weightedSingleAmount = !weightedColumns && description.match(
      /^(.+?)\s+(\d+(?:[.,]\d+)?)\s*(kg|kgs|kilo(?:gram)?s?|g|gm|grams?|l|lit(?:er|re)s?|ml)\s+(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)$/i,
    );
    const quantityColumns = !weightedColumns && !weightedSingleAmount && description.match(
      /^(.+?)\s+(\d+(?:[.,]\d+)?)\s+(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)\s+(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)$/i,
    );
    const explicitMultiplication = !weightedColumns && !quantityColumns && description.match(
      /^(.+?)\s+(\d+(?:[.,]\d+)?)\s*(?:x|×|@)\s*(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)(?:\s+(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?))?$/i,
    );
    const quantityAndAmount = !weightedColumns && !quantityColumns && !explicitMultiplication && description.match(
      /^(.+?)\s+(\d+(?:[.,]\d+)?)\s+(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)$/i,
    );
    const leadingQuantity = !weightedColumns && !quantityColumns && !explicitMultiplication && description.match(
      /^(\d+(?:[.,]\d+)?)\s*(?:x|×|qty\.?)\s+(.+?)\s+(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)$/i,
    );

    if (mrpColumns) {
      description = mrpColumns[1];
      quantity = parseReceiptNumber(mrpColumns[2]);
      unitPrice = parseReceiptNumber(mrpColumns[4]);
      price = parseReceiptNumber(mrpColumns[5]);
      explicitQuantity = true;
      confidence = amountMatches(quantity, unitPrice, price) ? "high" : "low";
    } else if (weightedColumns) {
      description = weightedColumns[1];
      quantity = parseReceiptNumber(weightedColumns[2]);
      unit = normalizeReceiptUnit(weightedColumns[3]);
      unitPrice = parseReceiptNumber(weightedColumns[4]);
      price = parseReceiptNumber(weightedColumns[5]);
      explicitQuantity = true;
      confidence = amountMatches(quantity, unitPrice, price) ? "high" : "medium";
    } else if (weightedSingleAmount) {
      description = weightedSingleAmount[1];
      quantity = parseReceiptNumber(weightedSingleAmount[2]);
      unit = normalizeReceiptUnit(weightedSingleAmount[3]);
      price = parseReceiptNumber(weightedSingleAmount[4]);
      explicitQuantity = true;
      confidence = "medium";
    } else if (quantityColumns) {
      description = quantityColumns[1];
      quantity = parseReceiptNumber(quantityColumns[2]);
      unitPrice = parseReceiptNumber(quantityColumns[3]);
      price = parseReceiptNumber(quantityColumns[4]);
      explicitQuantity = true;
      confidence = amountMatches(quantity, unitPrice, price) ? "high" : "medium";
    } else if (explicitMultiplication) {
      description = explicitMultiplication[1];
      quantity = parseReceiptNumber(explicitMultiplication[2]);
      unitPrice = parseReceiptNumber(explicitMultiplication[3]);
      price = explicitMultiplication[4] ? parseReceiptNumber(explicitMultiplication[4]) : multiplyMoney(quantity, unitPrice);
      explicitQuantity = true;
      confidence = explicitMultiplication[4] && !amountMatches(quantity, unitPrice, price) ? "medium" : "high";
    } else if (quantityAndAmount) {
      description = quantityAndAmount[1];
      quantity = parseReceiptNumber(quantityAndAmount[2]);
      price = parseReceiptNumber(quantityAndAmount[3]);
      explicitQuantity = true;
      confidence = "medium";
    } else if (leadingQuantity) {
      description = leadingQuantity[2];
      quantity = parseReceiptNumber(leadingQuantity[1]);
      price = parseReceiptNumber(leadingQuantity[3]);
      explicitQuantity = true;
      confidence = "medium";
    } else {
      const trailingAmount = description.match(/^(.*?)\s+(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)$/i);
      if (trailingAmount) {
        description = trailingAmount[1];
        price = parseReceiptNumber(trailingAmount[2]);
        confidence = "medium";
      } else {
        const quantityAtEnd = description.match(/^(.+?)\s+(\d+(?:[.,]\d+)?)\s*(kg|kgs|kilo(?:gram)?s?|g|gm|grams?|l|lit(?:er|re)s?|ml|pcs?|packs?)$/i);
        const quantityAtStart = description.match(/^(\d+(?:[.,]\d+)?)\s*(kg|kgs|kilo(?:gram)?s?|g|gm|grams?|l|lit(?:er|re)s?|ml|pcs?|packs?)\s+(.+)$/i);
        const packageMatch = quantityAtEnd ?? quantityAtStart;
        if (packageMatch) {
          description = quantityAtEnd ? packageMatch[1] : packageMatch[3];
          const packageQuantity = quantityAtEnd ? packageMatch[2] : packageMatch[1];
          const packageUnit = quantityAtEnd ? packageMatch[3] : packageMatch[2];
          const normalizedUnit = normalizeReceiptUnit(packageUnit);
          const packageSize = `${packageQuantity} ${normalizedUnit}`;
          const name = cleanReceiptDescription(description.replace(/\s+\d+(?:\.\d+)?\s*%?\s+tax(?:\s+item)?\s*$/i, ""));
          if (isPlausibleProductName(name)) {
            rows.push({
              sourceLine,
              name,
              quantity: null,
              unit: "item",
              packageSize,
              price: null,
              unitPrice: null,
              confidence: "low",
              category: categorizeReceiptItem(name),
            });
          }
          continue;
        }
      }
    }

    const name = cleanReceiptDescription(description.replace(/\s+\d+(?:\.\d+)?\s*%?\s+tax(?:\s+item)?\s*$/i, ""));
    if (!isPlausibleProductName(name) || isReceiptNonProductLine(name) || (headerIndex < 0 && !explicitQuantity && price === null)) continue;
    const safeQuantity = explicitQuantity && quantity !== null && quantity > 0 && quantity <= 1000 ? quantity : null;
    const safePrice = price !== null && price >= 0 ? price : null;
    const packageMatch = name.match(/\b(\d+(?:[.,]\d+)?)\s*(kg|kgs|kilo(?:gram)?s?|g|gm|grams?|l|lit(?:er|re)s?|ml|pcs?|packs?)\b/i);
    const packageSize = packageMatch ? `${packageMatch[1]} ${normalizeReceiptUnit(packageMatch[2])}` : "";
    rows.push({
      sourceLine,
      name: packageMatch ? cleanReceiptDescription(name.replace(packageMatch[0], "")) : name,
      quantity: safeQuantity,
      unit: explicitQuantity ? unit : "item",
      packageSize,
      price: safePrice,
      unitPrice,
      confidence: safePrice === null || headerIndex < 0 ? "low" : confidence,
      category: categorizeReceiptItem(name),
    });
  }
  return rows;
}

export function parseReceiptTotal(text: string): number | null {
  return parseReceiptTotals(text).total;
}

export function parseReceiptTotals(text: string): ReceiptTotals {
  const lines = text.split(/\r?\n/).map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean);
  const currency = lines.some(line => /₹|\brs\.?\b|\binr\b/i.test(line)) ? "INR"
    : lines.some(line => /\$/.test(line)) ? "USD"
      : lines.some(line => /€/.test(line)) ? "EUR"
        : lines.some(line => /£/.test(line)) ? "GBP" : "";
  const findAmount = (pattern: RegExp, summaryLine = false) => {
    const candidates = lines.filter(line => pattern.test(line)).reverse();
    for (const line of candidates) {
      if (summaryLine && !isLabeledAmountOnly(line, pattern)) continue;
      const amount = trailingReceiptAmount(line);
      if (amount !== null) return amount;
    }
    return null;
  };
  const subtotal = findAmount(/^\s*(?:sub\s?total|subtotal)\b/i, true);
  const discounts = sumLabeledAmounts(lines, /^\s*(?:discount|savings|coupon)\b/i);
  const taxes = sumLabeledAmounts(lines, /^\s*(?:tax(?:es)?|gst|cgst|sgst|igst|vat|cess)\b/i);
  const roundOff = findAmount(/^\s*round(?:ing)?\s?off\b/i, true);
  const total = findAmount(/^\s*(?:grand\s?total|amount\s?(?:due|paid)|net\s?amount|total\s?amount|balance\s?due|payable)\b/i, true)
    ?? findAmount(/^\s*total\b/i, true);
  return { currency, subtotal, discounts, taxes, roundOff, total };
}

export function reconcileReceiptLines(lines: Array<{ price: number | null }>, printedTotal: number | null): ReceiptReconciliation {
  const pricedRows = lines.filter(line => line.price !== null);
  const lineAmountTotal = pricedRows.length
    ? Math.round(pricedRows.reduce((sum, line) => sum + Math.round((line.price ?? 0) * 100), 0)) / 100
    : null;
  if (lineAmountTotal === null || printedTotal === null) {
    return { lineAmountTotal, printedTotal, difference: null, reconciled: null, itemCount: lines.length };
  }
  const difference = Math.round((lineAmountTotal - printedTotal) * 100) / 100;
  return {
    lineAmountTotal,
    printedTotal,
    difference,
    reconciled: Math.abs(difference) <= 0.02,
    itemCount: lines.length,
  };
}

function isReceiptItemHeader(line: string) {
  return /\b(?:item|product|description|particulars)\b/i.test(line)
    && /\b(?:qty|quantity|mrp|price|rate|amount)\b/i.test(line);
}

function isReceiptFooter(line: string) {
  return /^\s*(?:tot(?:al)?\s*(?:qty|quantity|items?|gross|disc(?:ount)?|amount)|sub\s*total|grand\s*total|total\s*[:=]|total\s+\d|net\s*amount|amount\s*due|round\s*off|cash\s*received|card\s*sale|wallet\s*[:=]|thank\s*you)/i.test(line);
}

function isReceiptNonProductLine(line: string) {
  const normalizedLine = line.replace(/[|:]+/g, " ").replace(/\s+/g, " ").trim();
  if (isReceiptItemHeader(line) || isReceiptFooter(line)) return true;
  if (/^(?:you have saved|cash received|card sale|total quantity|tot qty|total items|gross|round off|wallet|loyalty points|payment method)\b/i.test(normalizedLine)) return true;
  if (/^[\p{L} ]+\s*-\s*$/u.test(normalizedLine)) return true;
  if (/^(?:gstn|gstin|gst no|user|bill no|counter|phone|tel|mobile|address|city|wallet|current bill points|points till|total points|you have saved)\b/i.test(normalizedLine)) return true;
  if (/^(?:no\.?\s*\d|[\p{L} ]+\s+-\s*\d{2,6}$)/u.test(normalizedLine)) return true;
  if (/\b(?:road|street|avenue|pincode|pin code)\b/i.test(normalizedLine) && !/\d+\.\d{2}\s*$/.test(normalizedLine)) return true;
  const hasProductRowShape = /(?:\d[\d,]*(?:\.\d{1,2})?\s*(?:x|×|@)\s*\d|\b\d+(?:[.,]\d+)?\s*(?:kg|kgs|g|gm|grams?|l|ml)\b|\s(?:₹|rs\.?|inr)?\s*\d[\d,]*(?:\.\d{1,2})?\s*$)/i.test(normalizedLine);
  const metadataOnly = /^(?:\d{4,}|(?:gstin|gst no|tax id|invoice no|bill no|receipt no|order id|transaction id|cashier|counter|terminal|phone|tel|mobile|address)\b)/i.test(normalizedLine);
  if (metadataOnly) return true;
  if (/^(?:date|time)\b/i.test(normalizedLine) && /\b\d{1,4}[-/. :]\d{1,2}\b/.test(normalizedLine)) return true;
  const sectionOrPayment = /^(?:sub\s?total|grand\s?total|total|net\s?amount|amount\s?(?:due|paid)|tax(?:es)?|gst|cgst|sgst|igst|vat|cess|discount|coupon|savings|round(?:ing)?\s?off|change|cash|card|upi|payment|invoice|receipt|bill\s?(?:no|number)?|date|time|cashier|gstin|thank\s?you|balance|tender|loyalty|points?|member|earned)\b/i;
  if (sectionOrPayment.test(normalizedLine)) {
    const possibleProduct = normalizedLine.replace(sectionOrPayment, "").trim();
    const hasProductWordsAfterPrefix = /\p{L}{2,}/u.test(possibleProduct.replace(/(?:₹|rs\.?|inr|\$|€|£)?\s*-?\d[\d,]*(?:\.\d{1,2})?\s*$/i, ""));
    if (!hasProductRowShape || !hasProductWordsAfterPrefix) return true;
  }
  const header = /^(?:item|product|particulars|description|qty|quantity|rate|unit\s?price|mrp|amount|price|hsn|sku|barcode)(?:\s|$)/i;
  if (header.test(normalizedLine) && !hasProductRowShape) return true;
  const phoneOrTax = /\b(?:phone|mobile|gstin|pan)\b/i.test(normalizedLine)
    || /\b\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]\b/i.test(normalizedLine);
  return phoneOrTax;
}

export function isLikelyReceiptProduct(sourceLine: string, productName: string) {
  const cleanedName = cleanReceiptDescription(productName);
  return Boolean(sourceLine.trim()) && isPlausibleProductName(cleanedName)
    && !isReceiptNonProductLine(productName) && !isReceiptNonProductLine(sourceLine || productName);
}

function isPlausibleProductName(value: string) {
  return value.length >= 2 && /\p{L}/u.test(value)
    && !/^(?:item|product|particulars|description|qty|quantity|rate|unit price|mrp|amount|price|hsn|sku|barcode)$/i.test(value);
}

function cleanReceiptDescription(value: string) {
  return value
    .replace(/(?:₹|\brs\.?\b|\binr\b|\$|€|£)/gi, " ")
    .replace(/[|:]+/g, " ")
    .replace(/[^\p{L}\p{N}&'()./ -]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseReceiptNumber(value: string) {
  const normalized = value.includes(".") || !/,\d{1,2}$/.test(value)
    ? value.replace(/,/g, "")
    : value.replace(",", ".");
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeReceiptUnit(value: string) {
  const unit = value.toLowerCase();
  if (/^(?:kgs?|kilos?|kilograms?)$/.test(unit)) return "kg";
  if (/^(?:g|gm|grams?)$/.test(unit)) return "g";
  if (/^(?:l|lit(?:er|re)s?)$/.test(unit)) return "L";
  if (unit === "ml") return "ml";
  if (/^(?:pcs?|packs?)$/.test(unit)) return unit.startsWith("pack") ? "pack" : "pcs";
  return value;
}

function amountMatches(quantity: number | null, unitPrice: number | null, lineAmount: number | null) {
  return quantity !== null && unitPrice !== null && lineAmount !== null
    && Math.abs(Math.round(quantity * unitPrice * 100) - Math.round(lineAmount * 100)) <= 2;
}

function multiplyMoney(quantity: number | null, unitPrice: number | null) {
  if (quantity === null || unitPrice === null) return null;
  return Math.round(quantity * Math.round(unitPrice * 100)) / 100;
}

function trailingReceiptAmount(line: string) {
  const match = line.match(/(?:₹|\brs\.?\b|\binr\b|\$|€|£)?\s*(-?\d[\d,]*(?:\.\d{1,2})?)\s*$/i);
  return match ? parseReceiptNumber(match[1]) : null;
}

function sumLabeledAmounts(lines: string[], label: RegExp) {
  const amounts = lines.filter(line => label.test(line) && isLabeledAmountOnly(line, label))
    .map(trailingReceiptAmount).filter((value): value is number => value !== null);
  return amounts.length ? Math.round(amounts.reduce((sum, value) => sum + Math.round(value * 100), 0)) / 100 : null;
}

function isLabeledAmountOnly(line: string, label: RegExp) {
  const remainder = line.replace(label, "").replace(/\bat\b/gi, "").replace(/(?:₹|\brs\.?\b|\binr\b|\$|€|£)/gi, "")
    .replace(/-?\d[\d,]*(?:\.\d{1,2})?\s*$/, "").replace(/[:\s-]/g, "");
  return !/\p{L}/u.test(remainder);
}

export async function makeReceiptFingerprint(parts: {
  date: string;
  total: number | null;
  merchant: string;
  imageHash?: string;
  rows: Array<{ sourceLine: string; name: string; quantity: number | null; price: number | null }>;
}) {
  const normalized = [
    parts.imageHash ? `image:${parts.imageHash}` : "",
    normalizeFoodName(parts.merchant),
    parts.date,
    parts.total === null ? "" : parts.total.toFixed(2),
    ...parts.rows.map(row => `${normalizeFoodName(row.name)}|${row.quantity ?? ""}|${row.price === null ? "" : row.price.toFixed(2)}`).sort(),
  ].join("\n");
  const bytes = new TextEncoder().encode(normalized);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("");
}

export function receiptIsUnpaid(text: string) {
  return /\bunpaid\b|\bpayment\s*(?:status\s*)?[:=-]?\s*(?:pending|due|not paid)\b|\bpro\s*forma\b/i.test(text);
}

export function needsFoodReview(name: string) {
  return /\b(?:coins?|glycer(?:in|ine|ene|ol)|rose\s*water|soap|detergent|shampoo|toothpaste|cleaner|battery|batteries|plastic bags?)\b/i.test(name);
}

export function currentMonthExpenseTotal(expenses: Array<{ date: string; amount: number }>, today: string) {
  return expenses.filter(item => /^\d{4}-\d{2}-\d{2}$/.test(item.date) && item.date.slice(0,7) === today.slice(0,7) && item.date <= today && Number.isFinite(item.amount) && item.amount >= 0)
    .reduce((total, item) => total + Math.round(item.amount * 100), 0) / 100;
}

export function receiptReadyForAutoImport(rows: Array<{ name: string; price: number | null; confidence?: string; include: boolean }>, total: number | null, date: string, text: string, today: string) {
  return !receiptIsUnpaid(text) && Boolean(date) && date === today && total !== null && rows.length > 0
    && rows.every(row => row.include && row.confidence === "high" && row.price !== null && !needsFoodReview(row.name))
    && reconcileReceiptLines(rows, total).reconciled === true;
}

// Inventory recognition does not depend on a printed purchase date or reconciled bill total.
export function receiptHasImportableGroceries(rows: Array<{name: string; include: boolean; confidence?: string}>, text: string) {
  return !receiptIsUnpaid(text) && rows.some(row => row.include && row.name.trim() && (row.confidence === "high" || row.confidence === "medium") && !needsFoodReview(row.name));
}
