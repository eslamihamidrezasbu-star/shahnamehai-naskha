import fontkit from "@pdf-lib/fontkit";
import {
  PDFDocument, PDFName, type PDFFont, type PDFPage, TextRenderingMode, beginText, endText,
  popGraphicsState, pushGraphicsState, setFontAndSize, setTextMatrix, setTextRenderingMode, showText,
} from "pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { PageStore } from "./pageStore";
import type { Word } from "./pdf";

type Point = (x: number, y: number) => number[];

// OCR coordinates refer to the reader sheet, including its white margins.
// Invert the fitting and PDF.js viewport (crop box, rotation and user units).
function addLayer(page: PDFPage, font: PDFFont, words: Word[], aspect: number,
  width: number, height: number, point: Point) {
  const sheetW = Math.max(width, height / aspect), sheetH = sheetW * aspect;
  const offsetX = (sheetW - width) / 2, offsetY = (sheetH - height) / 2;
  const [ox, oy] = point(0, 0), [rx, ry] = point(1, 0), [ux, uy] = point(0, -1);
  const name = page.node.newFontDictionary("OCR", font.ref);
  page.pushOperators(pushGraphicsState(), beginText(), setFontAndSize(name, 1),
    setTextRenderingMode(TextRenderingMode.Invisible));
  for (const [i, word] of words.entries()) {
    const advance = font.widthOfTextAtSize(word.t, 1);
    if (!advance || !word.w || !word.h) continue;
    const sx = word.w * sheetW / advance, sy = word.h * sheetH;
    const [x, y] = point(word.x * sheetW - offsetX, (word.y + word.h * 0.85) * sheetH - offsetY);
    const space = words[i + 1]?.line === word.line ? " " : "";
    page.pushOperators(setTextMatrix((rx - ox) * sx, (ry - oy) * sx, (ux - ox) * sy, (uy - oy) * sy, x, y),
      showText(font.encodeText(word.t + space)));
  }
  page.pushOperators(endText(), popGraphicsState());
}

async function imagePage(output: PDFDocument, store: PageStore, n: number) {
  const width = 595, height = width * store.aspect;
  const canvas = await store.renderRaw(n, 1584, Math.round(1584 * store.aspect));
  try {
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(data => data ? resolve(data) : reject(new Error("JPEG encoding failed")), "image/jpeg", 0.94);
    });
    const image = await output.embedJpg(await blob.arrayBuffer());
    const page = output.addPage([width, height]);
    page.drawImage(image, { width, height });
    return { page, width, height, point: (x: number, y: number) => [x, height - y] };
  } finally {
    canvas.width = canvas.height = 1;
  }
}

async function originalPage(output: PDFDocument, input: PDFDocumentProxy, n: number) {
  const source = await input.getPage(n);
  const view = source.getViewport({ scale: 1 });
  const page = output.getPage(n - 1);
  // Only OCR pages reach here. If a broken text layer was replaced, keep
  // its visible appearance without copying its searchable glyphs twice.
  const content = await source.getTextContent();
  if (content.items.some(item => "str" in item && item.str.trim() && item.width)) {
    const scale = Math.min(3, Math.sqrt(4000000 / (view.width * view.height)));
    const viewport = source.getViewport({ scale, rotation: 0 });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    try {
      await source.render({ canvas, viewport, annotationMode: 0 }).promise;
      const image = await output.embedJpg(canvas.toDataURL("image/jpeg", .96));
      const [x, y, right, top] = source.view;
      page.node.delete(PDFName.of("Contents"));
      page.drawImage(image, { x, y, width: right - x, height: top - y });
    } finally {
      canvas.width = canvas.height = 1;
    }
  }
  return { page, width: view.width, height: view.height,
    point: (x: number, y: number) => view.convertToPdfPoint(x, y) };
}

export async function downloadSearchablePdf(store: PageStore, input: PDFDocumentProxy | undefined,
  title: string, signal: AbortSignal, report: (completed: number) => void) {
  signal.throwIfAborted();
  const path = process.env.NEXT_PUBLIC_BOOKWORM_PATH || "";
  const response = await fetch(path + "/pdfjs/standard_fonts/LiberationSans-Regular.ttf", { signal });
  if (!response.ok) throw new Error("PDF font unavailable");
  const bytes = await response.arrayBuffer();
  const output = input ? await PDFDocument.load(await input.getData(), { updateMetadata: false }) : await PDFDocument.create();
  signal.throwIfAborted();
  if (input && output.getPageCount() !== store.count) throw new Error("PDF page count mismatch");
  if (!input) output.setTitle(title);
  output.registerFontkit(fontkit);
  const font = await output.embedFont(bytes);
  for (let n = 1; n <= store.count; n++) {
    signal.throwIfAborted();
    const words = store.cachedWords(n);
    // Preserve native PDF text and original image streams without rasterizing.
    if (!input || (store.hasScan(n) && words.length)) {
      const { page, width, height, point } = input
        ? await originalPage(output, input, n) : await imagePage(output, store, n);
      if (words.length) addLayer(page, font, words, store.aspect, width, height, point);
    }
    signal.throwIfAborted();
    report(n);
    if (n % 8 === 0) await new Promise(resolve => setTimeout(resolve, 0));
  }
  const result = await output.save({ objectsPerTick: 25, updateFieldAppearances: false });
  signal.throwIfAborted();
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([result as Uint8Array<ArrayBuffer>], { type: "application/pdf" }));
  link.download = (title.replace(/[\\/:*?"<>|]/g, "_").slice(0, 120) || "Bookworm") + " - OCR.pdf";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
