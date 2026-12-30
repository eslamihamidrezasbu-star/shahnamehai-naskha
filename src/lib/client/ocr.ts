import { trackScan } from "./backgroundScans";
import type { Worker } from "tesseract.js";
import type { Word } from "./pdf";
import type { PageStore } from "./pageStore";

export const scanLanguages = {
  "rus+eng": "Русский и английский",
  rus: "Русский",
  eng: "Английский",
  spa: "Испанский",
  deu: "Немецкий",
  ita: "Итальянский",
  fra: "Французский",
};
export type ScanLanguage = keyof typeof scanLanguages;
export const defaultScanLanguage: ScanLanguage = "rus+eng";
export function isScanLanguage(code: string | null): code is ScanLanguage {
  return code !== null && Object.hasOwn(scanLanguages, code);
}

async function start(language: ScanLanguage) {
  const { createWorker } = await import("tesseract.js");
  const base = (process.env.NEXT_PUBLIC_BOOKWORM_PATH || "") + "/ocr";
  // Initialization failures while loading language data go to errorHandler.
  return new Promise<Worker>((resolve, reject) => {
    createWorker(language.split("+"), 1, {
      workerPath: base + "/worker.min.js", workerBlobURL: false,
      corePath: base, langPath: base, cacheMethod: "none", errorHandler: reject,
    }).then(resolve, reject);
  });
}

// Reuse one worker for the batch, only starting it for a page without text.
export class ScanReader {
  private worker?: Promise<Worker>;
  private inFlight?: ReturnType<Worker["recognize"]>;
  constructor(private language: ScanLanguage) {}

  async read(canvas: HTMLCanvasElement, signal: AbortSignal) {
    const worker = await (this.worker ??= start(this.language));
    signal.throwIfAborted();
    // TSV omits per-character alternatives and nested layout objects.
    this.inFlight = worker.recognize(canvas, {}, { text: false, tsv: true });
    const { data } = await this.inFlight;
    signal.throwIfAborted();
    if (data.tsv == null) throw new Error("Missing OCR output");
    const words: Word[] = [];
    let line = 0;
    for (const row of data.tsv.split("\n")) {
      if (row.startsWith("4\t")) line++;
      if (!row.startsWith("5\t")) continue;
      const fields = row.split("\t");
      const [x, y, width, height] = fields.slice(6, 10).map(Number);
      const t = fields[11]?.trim();
      if (t && width > 0 && height > 0) words.push({
        t, line, x: x / canvas.width, y: y / canvas.height,
        w: width / canvas.width, h: height / canvas.height,
      });
    }
    return words;
  }

  close() {
    // Tesseract encodes the canvas asynchronously before calling postMessage.
    // Let this page settle before terminating the worker on cancellation.
    const worker = this.worker;
    this.worker = undefined;
    if (!worker) return;
    const terminate = () => worker.then(w => w.terminate(), () => {});
    void (this.inFlight ? this.inFlight.then(terminate, terminate) : terminate());
  }
}

// Each worker loads its own models and WebAssembly heap alongside the 3D reader.
export function scanConcurrency() {
  const cores = navigator.hardwareConcurrency || 2;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  if (cores < 4 || (memory && memory <= 4)) return 1;
  return cores >= 8 && memory && memory >= 8 ? 3 : 2;
}

type ScanState = {
  status: "idle" | "switching" | "running" | "done" | "failed" | "exporting" | "exported" | "exportFailed";
  completed: number;
  total: number;
  found: number;
};
type Listener = (page?: number) => void;

// One job per open book. Panels can subscribe and unsubscribe independently.
export class BookScan {
  private state: ScanState = { status: "idle", completed: 0, total: 0, found: 0 };
  private active?: AbortController;
  private listeners = new Set<Listener>();

  snapshot = () => this.state;
  subscribe = (listener: Listener) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private publish(state: ScanState, page?: number) {
    this.state = state;
    this.listeners.forEach(listener => listener(page));
  }

  stop() {
    if (!this.active) return;
    this.active.abort();
    this.active = undefined;
    this.publish({ ...this.state, status: "idle" });
  }

  async selectLanguage(store: PageStore, code: string) {
    if (this.active || this.state.status === "switching" || !isScanLanguage(code) || code === store.scanLanguage()) return;
    this.publish({ status: "switching", completed: 0, total: 0, found: 0 });
    try {
      await store.loadScanLanguage(code);
    } finally {
      this.publish({ ...this.state, status: "idle" });
    }
  }

  async run(store: PageStore, target: number[] | "book" | "pdf" = "book") {
    if (this.active || this.state.status === "switching") return;
    const job = new AbortController();
    this.active = job;
    const pages = Array.isArray(target) ? target : undefined;
    const total = pages?.length ?? store.count;
    const readers = Array.from({ length: Math.min(total, scanConcurrency()) }, () => new ScanReader(store.scanLanguage()));
    const release = () => readers.forEach(reader => reader.close());
    job.signal.addEventListener("abort", release, { once: true });
    let next = 0, completed = 0, found = 0;
    this.publish({ status: "running", completed, total, found });
    trackScan(store, pages);
    try {
      await Promise.all(readers.map(async reader => {
        while (!job.signal.aborted && next < total) {
          const index = next++;
          const page = pages ? pages[index] : index + 1;
          const words = await store.recognize(page, reader, job.signal);
          if (job.signal.aborted) return;
          if (words.length) found++;
          this.publish({ status: "running", completed: ++completed, total, found }, page);
        }
      }));
      if (job.signal.aborted) return;
      if (target === "pdf" && found) {
        job.signal.removeEventListener("abort", release);
        release();
        const report = (completed: number) => this.publish({ status: "exporting", completed, total, found });
        report(0);
        await store.exportPdf(job.signal, report);
        if (!job.signal.aborted) this.publish({ ...this.state, status: "exported" });
      } else {
        this.publish({ ...this.state, status: "done" });
      }
    } catch {
      if (!job.signal.aborted) this.publish({ ...this.state, status: this.state.status === "exporting" ? "exportFailed" : "failed" });
    } finally {
      if (this.active === job) {
        job.abort();
        this.active = undefined;
      }
    }
  }
}
