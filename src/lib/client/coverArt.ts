import type { BookMeta } from "../types";
import { downloadBook } from "./api";
import { openBook, type BookDocument } from "./books";
import { makeCanvas } from "./textures";

// Only keep small previews in memory. A disconnected vault must leave no plaintext thumbnails.
const previews = new Map<string, HTMLCanvasElement | null>();

async function preview(doc: BookDocument) {
  if (doc.pdf) {
    const page = await doc.pdf.getPage(1);
    const content = await page.getTextContent();
    // Avoid using an ordinary page of body text as a dust jacket.
    if (content.items.map(i => "str" in i ? i.str : "").join("").length > 240) return null;
    const { OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    if (!(await page.getOperatorList()).fnArray.some(op =>
      op === OPS.paintImageXObject || op === OPS.paintInlineImageXObject)) return null;
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: 1088 / Math.max(base.width, base.height) });
    const canvas = makeCanvas(viewport.width, viewport.height);
    await page.render({ canvas, viewport }).promise;
    return canvas;
  }
  if (!doc.cover) return null;
  const bmp = await doc.cover();
  try {
    const ratio = Math.min(1, 1088 / Math.max(bmp.width, bmp.height));
    const canvas = makeCanvas(bmp.width * ratio, bmp.height * ratio);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally { bmp.close(); }
}

// Persist a bounded raster thumbnail with the local book, never a remote URL.
export async function thumbnail(blob: Blob) {
  if (!blob.size || blob.size > 8 * 1024 * 1024) return;
  const bmp = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, 384 / Math.max(bmp.width, bmp.height));
    const canvas = makeCanvas(Math.max(1, Math.round(bmp.width * scale)), Math.max(1, Math.round(bmp.height * scale)));
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", .82);
  } finally { bmp.close(); }
}

async function externalCover(jpeg: string) {
  const image = new Image();
  image.src = jpeg;
  await image.decode();
  const canvas = makeCanvas(image.width, image.height);
  canvas.getContext("2d")!.drawImage(image, 0, 0);
  return canvas;
}

export async function rememberCover(id: string, doc: BookDocument, jpeg?: string) {
  if (jpeg) return externalCover(jpeg);
  if (!previews.has(id)) {
    const art = await preview(doc).catch(() => null);
    if (previews.size >= 8) previews.delete(previews.keys().next().value!);
    previews.set(id, art);
  }
  return previews.get(id);
}

export async function shelfCover(book: BookMeta) {
  if (book.coverJpeg) return externalCover(book.coverJpeg);
  if (previews.has(book.id)) return previews.get(book.id);
  const doc = await openBook(await downloadBook(book, () => {}));
  try { return await rememberCover(book.id, doc); }
  finally { await doc.pdf?.loadingTask.destroy(); }
}
