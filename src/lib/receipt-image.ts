const MAX_OCR_WIDTH = 2200;
const MIN_OCR_WIDTH = 1400;
const MAX_OCR_HEIGHT = 8000;
const MAX_OCR_PIXELS = 14_000_000;

export async function preprocessReceiptForOcr(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const targetWidthScale = bitmap.width < MIN_OCR_WIDTH ? MIN_OCR_WIDTH / bitmap.width
      : bitmap.width > MAX_OCR_WIDTH ? MAX_OCR_WIDTH / bitmap.width : 1;
    const scale = Math.min(targetWidthScale, MAX_OCR_HEIGHT / bitmap.height, Math.sqrt(MAX_OCR_PIXELS / (bitmap.width * bitmap.height)));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Image processing is unavailable in this browser.");
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, width, height);

    const pixels = context.getImageData(0, 0, width, height);
    for (let index = 0; index < pixels.data.length; index += 4) {
      const luminance = pixels.data[index] * 0.299 + pixels.data[index + 1] * 0.587 + pixels.data[index + 2] * 0.114;
      const enhanced = Math.max(0, Math.min(255, (luminance - 128) * 1.12 + 128));
      pixels.data[index] = enhanced;
      pixels.data[index + 1] = enhanced;
      pixels.data[index + 2] = enhanced;
    }
    context.putImageData(pixels, 0, 0);

    const processed = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Could not prepare the receipt image for OCR.")), "image/png");
    });
    return processed;
  } finally {
    bitmap.close();
  }
}

// Preserve the original colour image for Gemini; only resize/compress oversized uploads.
export async function prepareReceiptForAi(file: File): Promise<Blob> {
  if (file.size <= 6 * 1024 * 1024 && ["image/jpeg","image/png","image/webp"].includes(file.type)) return file;
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const scale = Math.min(1, 2400 / bitmap.width, 6500 / bitmap.height, Math.sqrt(8_000_000/(bitmap.width*bitmap.height)));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1,Math.round(bitmap.width*scale));
    canvas.height = Math.max(1,Math.round(bitmap.height*scale));
    const ctx=canvas.getContext("2d");
    if (!ctx) throw new Error("Cannot prepare this image.");
    ctx.fillStyle="#fff"; ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    return await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob && blob.size<=6*1024*1024 ?resolve(blob):reject(new Error("Could not compress receipt. Try a clearer JPEG.")),"image/jpeg",0.82));
  } finally {bitmap.close();}
}
