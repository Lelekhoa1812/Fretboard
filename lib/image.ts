/**
 * Shrinks a photo in the browser before it is sent: longest side 1024 px,
 * JPEG, small enough for the request cap. Returns a data URL, or null if the
 * file is not an image the browser can decode.
 */
export async function downscaleImage(file: File, maxSide = 1024, maxChars = 170_000): Promise<string | null> {
  if (!file.type.startsWith('image/')) return null;
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    return null;
  }
  let side = maxSide;
  for (let attempt = 0; attempt < 4; attempt++) {
    const scale = Math.min(1, side / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/jpeg', attempt === 0 ? 0.8 : 0.65);
    if (url.length <= maxChars) {
      bmp.close();
      return url;
    }
    side = Math.round(side * 0.75);
  }
  bmp.close();
  return null;
}
