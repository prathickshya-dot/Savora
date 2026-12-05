import { NextResponse } from "next/server";
import foodKeeperData from "@/data/foodkeeper.json";
import { getFoodKeeperProductById, isFoodKeeperReferenceCompatible, isLikelyReceiptProduct } from "@/lib/autofresh";
import { checkAiRateLimit, getAuthorizedKitchenContext, getGeminiClient, getGeminiModel } from "@/lib/ai/server";

type FoodKeeperRecord = { ID: number; Name: string; Name_subtitle?: string | null };
const foodKeeperProducts = Object.values((foodKeeperData as { products: Record<string, FoodKeeperRecord> }).products);
const foodKeeperById = new Map(foodKeeperProducts.map(product => [`foodkeeper:${product.ID}`, product]));
const foodKeeperOptions = foodKeeperProducts.map(product =>
  `foodkeeper:${product.ID} | ${product.Name}${product.Name_subtitle ? ` — ${product.Name_subtitle}` : ""}`,
).join("\n");

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

const receiptSchema = {
  type: "OBJECT",
  properties: {
    paymentStatus: { type: "STRING", enum: ["paid", "unpaid", "unknown"] },
    merchant: { type: "STRING" },
    receiptNumber: { type: "STRING" },
    purchaseDate: { type: "STRING" },
    purchaseTime: { type: "STRING" },
    currency: { type: "STRING" },
    printedProductCount: { type: "NUMBER", nullable: true },
    printedTotalQuantity: { type: "NUMBER", nullable: true },
    subtotal: { type: "NUMBER", nullable: true },
    discounts: { type: "NUMBER", nullable: true },
    taxes: { type: "NUMBER", nullable: true },
    roundOff: { type: "NUMBER", nullable: true },
    total: { type: "NUMBER", nullable: true },
    items: {
      type: "ARRAY",
      maxItems: 80,
      items: {
        type: "OBJECT",
        properties: {
          sourceLine: { type: "STRING" },
          originalDescription: { type: "STRING" },
          name: { type: "STRING" },
          brand: { type: "STRING" },
          variant: { type: "STRING" },
          quantity: { type: "NUMBER", nullable: true },
          unit: { type: "STRING" },
          packageSize: { type: "STRING" },
          barcode: { type: "STRING" },
          unitPrice: { type: "NUMBER", nullable: true },
          lineAmount: { type: "NUMBER", nullable: true },
          price: { type: "NUMBER", nullable: true },
          extractionConfidence: { type: "STRING", enum: ["high", "medium", "low"] },
          validationStatus: { type: "STRING", enum: ["validated", "review"] },
          category: { type: "STRING", enum: ["Produce", "Dairy", "Grains", "Protein", "Bakery", "Frozen", "Pantry", "Other"] },
          storage: { type: "STRING", enum: ["Fridge", "Freezer", "Pantry", "Room temperature"] },
          actualPackageDate: { type: "STRING" },
          referenceId: { type: "STRING" },
        },
        required: ["sourceLine", "originalDescription", "name", "brand", "variant", "quantity", "unit", "packageSize", "barcode", "unitPrice", "lineAmount", "price", "extractionConfidence", "validationStatus", "category", "storage", "actualPackageDate", "referenceId"],
      },
    },
  },
  required: ["paymentStatus", "merchant", "receiptNumber", "purchaseDate", "purchaseTime", "currency", "printedProductCount", "printedTotalQuantity", "subtotal", "discounts", "taxes", "roundOff", "total", "items"],
};

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid receipt extraction request." }, { status: 400 });
  const payload = body as Record<string, unknown>;
  if (payload.receiptAiConsent !== true) return NextResponse.json({ error: "Confirm the receipt-specific AI notice before sending this image." }, { status: 403 });
  if (typeof payload.image !== "string" || payload.image.length < 100 || payload.image.length > 8_500_000) {
    return NextResponse.json({ error: "Choose a receipt image smaller than 6 MB." }, { status: 413 });
  }
  if (!["image/jpeg", "image/png", "image/webp"].includes(String(payload.mimeType))) {
    return NextResponse.json({ error: "Use a JPEG, PNG or WebP receipt image." }, { status: 415 });
  }
  if (typeof payload.ocrText !== "string" || payload.ocrText.length > 20_000) {
    return NextResponse.json({ error: "Receipt text is missing or too long. Scan the bill again." }, { status: 400 });
  }
  const image = payload.image as string;
  const mimeType = payload.mimeType as string;

  const auth = await getAuthorizedKitchenContext(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  if (!checkAiRateLimit(auth.userId)) return NextResponse.json({ error: "AutoFresh AI is receiving requests too quickly. Please wait a minute and try again." }, { status: 429 });
  const ai = getGeminiClient();
  if (!ai) return NextResponse.json({ error: "Gemini receipt extraction is not configured. You can continue with on-device OCR." }, { status: 503 });

  try {
    const response = await ai.models.generateContent({
      model: getGeminiModel(),
      contents: [
        {
          text: `Read any explicit paid/unpaid status or pro forma marking; return paymentStatus as paid, unpaid, or unknown. Understand the receipt as a document, not a fixed column layout. Extract grocery line items only from product records; exclude merchant/address/contact details, tax identifiers, receipt metadata, headers, subtotals, discounts, taxes, totals, payment, loyalty, and promotional text. Use both the image and OCR text. Do not treat a billing keyword inside a complete product description as metadata when the row context clearly shows an item. Never infer a brand, variant, quantity, unit, package size, unit price, line amount, barcode, purchase date/time, receipt number, currency or package expiry date. Use empty strings for absent text and null for absent numbers. Preserve exact printed text in sourceLine and originalDescription; normalize common abbreviations only in name. Keep packageSize separate from purchased quantity. If quantity and unit price are present, validate their product against the line amount using decimal arithmetic; mark validationStatus "review" when uncertain or inconsistent, otherwise "validated". Do not change numeric values to force reconciliation. Distinguish item line amount from receipt total. Extract subtotal, discounts, taxes, round-off, printed product count and total quantity only when explicitly printed. actualPackageDate may contain a date only when an explicit expiry/use-by/best-before date is visible and clearly attached to that product. purchaseDate must be an explicit transaction date in YYYY-MM-DD. Choose referenceId only from the provided FoodKeeper IDs for a compatible food and processing/storage form; otherwise return empty. Never invent reference durations. Product category, storage and confidence are suggestions, not facts when unclear.\nExisting FoodKeeper IDs and product names:\n${foodKeeperOptions}\nOCR text:\n${payload.ocrText}`,
        },
        { inlineData: { mimeType, data: image } },
      ],
      config: {
        systemInstruction: "You are a cautious universal receipt transcription assistant. Use only visible/document evidence; unknown values must remain unknown. Never manufacture products, quantities, prices, brands, dates, currency, expiry dates or storage durations. Never treat a receipt transaction date as a package expiry date. You may select only an exact compatible FoodKeeper ID supplied by the system. Return only the requested JSON.",
        responseMimeType: "application/json",
        responseJsonSchema: receiptSchema,
        maxOutputTokens: 7000,
        temperature: 0,
      },
    });
    const result: unknown = JSON.parse(response.text ?? "");
    if (!result || typeof result !== "object" || !Array.isArray((result as { items?: unknown }).items)) {
      throw new Error("Gemini returned an invalid receipt item list.");
    }
    const row = result as {
      paymentStatus?: unknown; merchant?: unknown; receiptNumber?: unknown; purchaseDate?: unknown; purchaseTime?: unknown; currency?: unknown;
      printedProductCount?: unknown; printedTotalQuantity?: unknown; subtotal?: unknown; discounts?: unknown; taxes?: unknown;
      roundOff?: unknown; total?: unknown; items: unknown[];
    };
    const items = row.items.flatMap(item => {
      if (!item || typeof item !== "object") return [];
      const candidate = item as Record<string, unknown>;
      if (typeof candidate.name !== "string" || !candidate.name.trim()) return [];
      const sourceLine = typeof candidate.sourceLine === "string" ? candidate.sourceLine.trim() : "";
      if (!isLikelyReceiptProduct(sourceLine, candidate.name)) return [];
      const quantity = typeof candidate.quantity === "number" && Number.isFinite(candidate.quantity) && candidate.quantity > 0 && candidate.quantity <= 1000 ? candidate.quantity : null;
      const lineAmountCandidate = typeof candidate.lineAmount === "number" ? candidate.lineAmount : candidate.price;
      const price = typeof lineAmountCandidate === "number" && Number.isFinite(lineAmountCandidate) && lineAmountCandidate >= 0 ? lineAmountCandidate : null;
      const unitPrice = typeof candidate.unitPrice === "number" && Number.isFinite(candidate.unitPrice) && candidate.unitPrice >= 0 ? candidate.unitPrice : null;
      const amountMismatch = quantity !== null && unitPrice !== null && price !== null
        && Math.abs(Math.round(quantity * unitPrice * 100) - Math.round(price * 100)) > 2;
      const requestedReferenceId = typeof candidate.referenceId === "string" ? candidate.referenceId.trim() : "";
      const requestedReference = foodKeeperById.has(requestedReferenceId)
        ? getFoodKeeperProductById(requestedReferenceId) : null;
      const referenceId = isFoodKeeperReferenceCompatible(candidate.name, requestedReference) ? requestedReferenceId : "";
      const allowedCategories = ["Produce", "Dairy", "Grains", "Protein", "Bakery", "Frozen", "Pantry", "Other"];
      const allowedStorage = ["Fridge", "Freezer", "Pantry", "Room temperature"];
      return [{
        sourceLine: sourceLine.slice(0, 300),
        originalDescription: typeof candidate.originalDescription === "string" ? candidate.originalDescription.trim().slice(0, 300) : "",
        name: candidate.name.trim().slice(0, 120),
        brand: typeof candidate.brand === "string" ? candidate.brand.trim().slice(0, 100) : "",
        variant: typeof candidate.variant === "string" ? candidate.variant.trim().slice(0, 100) : "",
        quantity,
        unit: typeof candidate.unit === "string" ? candidate.unit.trim().slice(0, 24) : "item",
        packageSize: typeof candidate.packageSize === "string" ? candidate.packageSize.trim().slice(0, 50) : "",
        barcode: typeof candidate.barcode === "string" && /^\d{8,14}$/.test(candidate.barcode.trim()) ? candidate.barcode.trim() : "",
        unitPrice,
        lineAmount: price,
        price,
        extractionConfidence: amountMismatch ? "low"
          : ["high", "medium", "low"].includes(String(candidate.extractionConfidence)) ? candidate.extractionConfidence : "low",
        validationStatus: !amountMismatch && candidate.validationStatus === "validated" ? "validated" : "review",
        category: typeof candidate.category === "string" && allowedCategories.includes(candidate.category) ? candidate.category : "Other",
        storage: typeof candidate.storage === "string" && allowedStorage.includes(candidate.storage) ? candidate.storage : "Pantry",
        actualPackageDate: validDate(candidate.actualPackageDate) ? candidate.actualPackageDate : "",
        referenceId,
      }];
    }).slice(0, 80);
    const total = typeof row.total === "number" && Number.isFinite(row.total) && row.total >= 0 ? row.total : null;
    return NextResponse.json({
      paymentStatus: row.paymentStatus === "unpaid" || row.paymentStatus === "paid" ? row.paymentStatus : "unknown",
      merchant: typeof row.merchant === "string" ? row.merchant.trim().slice(0, 120) : "",
      receiptNumber: typeof row.receiptNumber === "string" ? row.receiptNumber.trim().slice(0, 80) : "",
      purchaseDate: validDate(row.purchaseDate) ? row.purchaseDate : "",
      purchaseTime: typeof row.purchaseTime === "string" ? row.purchaseTime.trim().slice(0, 20) : "",
      currency: typeof row.currency === "string" ? row.currency.trim().slice(0, 8) : "",
      printedProductCount: typeof row.printedProductCount === "number" && Number.isInteger(row.printedProductCount) && row.printedProductCount >= 0 ? row.printedProductCount : null,
      printedTotalQuantity: typeof row.printedTotalQuantity === "number" && Number.isFinite(row.printedTotalQuantity) && row.printedTotalQuantity >= 0 ? row.printedTotalQuantity : null,
      subtotal: typeof row.subtotal === "number" && Number.isFinite(row.subtotal) && row.subtotal >= 0 ? row.subtotal : null,
      discounts: typeof row.discounts === "number" && Number.isFinite(row.discounts) && row.discounts >= 0 ? row.discounts : null,
      taxes: typeof row.taxes === "number" && Number.isFinite(row.taxes) && row.taxes >= 0 ? row.taxes : null,
      roundOff: typeof row.roundOff === "number" && Number.isFinite(row.roundOff) ? row.roundOff : null,
      total,
      items,
      requiresUserReview: true,
    });
  } catch (error) {
    console.error("Gemini AutoFresh receipt extraction failed", error);
    const message = error instanceof Error ? error.message : "";
    if (/429|RESOURCE_EXHAUSTED|quota/i.test(message)) return NextResponse.json({ error: "Gemini quota or rate limit reached. Try again later or review the OCR results." }, {status:429});
    if (/401|403|API_KEY_INVALID|PERMISSION_DENIED/i.test(message)) return NextResponse.json({ error: "Gemini API authorization failed. Check your existing server API key and model access." }, {status:502});
    if (/404|NOT_FOUND/i.test(message)) return NextResponse.json({ error: "The configured Gemini model is unavailable for receipt images. Check GEMINI_MODEL." }, {status:502});
    return NextResponse.json({ error: "Gemini could not read this receipt. Retry with a clearer image or review the on-device OCR results." }, { status: 502 });
  }
}
