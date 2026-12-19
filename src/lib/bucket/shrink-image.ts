/**
 * Shrinks a phone photo before it is sent to be read.
 *
 * A raw phone photo is 3-12 MB; a receipt reads fine at 1600 px on the long side. Smaller
 * uploads are faster on a phone connection and cheaper per read, since the vision model is
 * billed on the image's tokens.
 */
export async function shrinkToDataUrl(file: File, maxSide = 1600, quality = 0.82): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas is unavailable");
    ctx.drawImage(bitmap, 0, 0, w, h);
    return canvas.toDataURL("image/jpeg", quality);
  } finally {
    bitmap.close();
  }
}
