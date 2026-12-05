import { NextResponse } from "next/server";
import { checkAiRateLimit, getAuthorizedKitchenContext, getGeminiClient, getGeminiModel } from "@/lib/ai/server";

const recognitionSchema = {
  type: "OBJECT",
  properties: {
    items: {
      type: "ARRAY",
      maxItems: 20,
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" },
          amount: { type: "STRING" },
          confidence: { type: "STRING", enum: ["high", "medium", "low"] },
        },
        required: ["name", "amount", "confidence"],
      },
    },
  },
  required: ["items"],
};

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid image recognition request." }, { status: 400 });
  const payload = body as { aiDataConsent?: unknown; image?: unknown; mimeType?: unknown };
  if (payload.aiDataConsent !== true) return NextResponse.json({ error: "Accept the AI data-use notice before sending an image." }, { status: 403 });
  if (typeof payload.image !== "string" || payload.image.length < 100 || payload.image.length > 8_500_000) {
    return NextResponse.json({ error: "Choose a photo smaller than 6 MB." }, { status: 413 });
  }
  if (payload.mimeType !== "image/jpeg" && payload.mimeType !== "image/png" && payload.mimeType !== "image/webp") {
    return NextResponse.json({ error: "Use a JPEG, PNG or WebP image." }, { status: 415 });
  }
  const auth = await getAuthorizedKitchenContext(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  if (!checkAiRateLimit(auth.userId)) return NextResponse.json({ error: "Savora AI is receiving requests too quickly. Please wait a minute and try again." }, { status: 429 });
  const ai = getGeminiClient();
  if (!ai) return NextResponse.json({ error: "Gemini ingredient recognition is not configured." }, { status: 503 });

  try {
    const response = await ai.models.generateContent({
      model: getGeminiModel(),
      contents: [
        { text: "Identify only clearly visible food ingredients in this kitchen photo. Do not guess hidden contents or exact quantity from perspective. Return an empty amount when it cannot be reliably determined. Mark uncertainty low or medium. Do not identify people, infer health details, or take any action." },
        { inlineData: { mimeType: payload.mimeType, data: payload.image } },
      ],
      config: {
        systemInstruction: "You are a cautious visual food ingredient assistant. Do not invent item identities or quantities. If uncertain, use low confidence or omit it. Return only the requested JSON.",
        responseMimeType: "application/json",
        responseJsonSchema: recognitionSchema,
        maxOutputTokens: 800,
        temperature: 0.1,
      },
    });
    const result: unknown = JSON.parse(response.text ?? "");
    if (!result || typeof result !== "object" || !Array.isArray((result as { items?: unknown }).items)) {
      throw new Error("Gemini returned an invalid ingredient list.");
    }
    const items = (result as { items: unknown[] }).items.flatMap(item => {
      if (!item || typeof item !== "object") return [];
      const row = item as Record<string, unknown>;
      if (typeof row.name !== "string" || !row.name.trim() || !["high", "medium", "low"].includes(String(row.confidence))) return [];
      return [{ name: row.name.trim().slice(0, 100), amount: typeof row.amount === "string" ? row.amount.slice(0, 80) : "", confidence: row.confidence }];
    }).slice(0, 20);
    return NextResponse.json({ items, generated: true, requiresUserReview: true });
  } catch (error) {
    console.error("Gemini ingredient photo recognition failed", error);
    return NextResponse.json({ error: "Savora AI could not identify ingredients in this image. You can enter them manually." }, { status: 502 });
  }
}
