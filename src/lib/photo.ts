/** Réduit une photo dans le navigateur : envoi rapide, orientation appliquée et métadonnées (position GPS comprise) retirées. */
async function resize(bitmap: ImageBitmap, max: number, quality: number): Promise<Blob> {
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", quality));
  if (!blob) throw new Error("Conversion impossible");
  return blob;
}

export async function preparePhoto(file: File): Promise<{ full: Blob; compact: Blob }> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("Cette image ne peut pas être lue. Choisissez une photo JPG, PNG ou WebP.");
  }
  try {
    return { full: await resize(bitmap, 1920, 0.82), compact: await resize(bitmap, 800, 0.62) };
  } finally {
    bitmap.close();
  }
}
