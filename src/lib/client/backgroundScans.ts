import type { PageStore } from "./pageStore";
import type { BookMeta } from "../types";

type Pending = { id: string; hash: string; pages?: number[] };
type Job = Pending & { store: PageStore; detached: boolean };
type Notice = { id: string; title: string; store?: PageStore; failed?: boolean; found?: number };
const jobs = new Map<string, Job>();
const listeners = new Set<() => void>();
const empty: Notice[] = [];
let notices = empty;
export const shelfScans = {
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  },
  snapshot: () => notices,
  server: () => empty,
};

function update(id: string, notice?: Notice) {
  notices = notices.filter(item => item.id !== id);
  if (notice) notices.push(notice);
  listeners.forEach(fn => fn());
}

export function dismissScan(id: string) {
  jobs.get(id)?.store.scans.stop();
  update(id);
}

// The job owns the document while no reader is mounted. Never retain a
// completed book in the shelf UI, only a small completion notice.
export function trackScan(store: PageStore, pages?: number[]) {
  const { id, hash, title } = store.identity;
  const job = { id, hash, store, pages, detached: false };
  jobs.set(id, job);
  update(id, { id, title, store });
  const unsubscribe = store.scans.subscribe(() => {
    const { status, found } = store.scans.snapshot();
    if (status === "running" || status === "exporting") return;
    unsubscribe();
    jobs.delete(id);
    const failed = status === "failed" || status === "exportFailed" || store.saveFailed;
    update(id, job.detached && status !== "idle" ? { id, title, found, failed } : undefined);
    if (job.detached) store.dispose();
  });
}

export function releaseReader(store: PageStore) {
  const job = jobs.get(store.identity.id);
  if (job?.store !== store) return store.dispose();
  job.detached = true;
  store.releaseGraphics();
}

export function takeScan(id: string, hash: string) {
  const job = jobs.get(id);
  if (!job) {
    update(id);
    return;
  }
  if (job.hash !== hash) {
    dismissScan(id);
    return;
  }
  job.detached = false;
  return job.store;
}

// Offline navigation uses location.assign, replacing the JS runtime. Pass only
// the job description to the next route. Never resume a download automatically.
const key = "bookworm.ocr.navigation";
export function saveScanNavigation() {
  const pending = [...jobs.values()].map(({ id, hash, pages }) => ({ id, hash, pages }));
  try { sessionStorage.setItem(key, JSON.stringify(pending)); } catch { /* Completed pages remain in IndexedDB. */ }
}

async function resume({ id, hash, pages }: Pending, book: BookMeta) {
  const [{ downloadBook }, { bookHash }, { openBook }, { PageStore }] = await Promise.all([
    import("./api"), import("./bookSource"), import("./books"), import("./pageStore"),
  ]);
  const input = await downloadBook(book, () => {});
  if (hash && await bookHash(input) !== hash) throw new Error("Book changed");
  const store = new PageStore(await openBook(input), book, "white");
  try {
    await store.init(id, hash);
    if (pages && !pages.every(n => Number.isInteger(n) && n > 0 && n <= store.count)) return;
    void store.scans.run(store, pages);
  } finally {
    releaseReader(store);
  }
}

let restoring: Promise<void> | undefined;
export function restoreScanNavigation() {
  return restoring ??= (async () => {
    try {
      const raw = sessionStorage.getItem(key);
      sessionStorage.removeItem(key);
      if (!raw) return;
      const pending: Pending[] = JSON.parse(raw);
      if (!Array.isArray(pending) || !pending.length) return;
      const { listBooks } = await import("./api");
      const books = await listBooks();
      for (const item of pending) {
        const book = books.find(b => b.id === item.id);
        if (!book || jobs.has(item.id)) continue;
        await resume(item, book).catch(() => update(book.id, { id: book.id, title: book.title, failed: true }));
      }
    } catch { /* No valid handoff for this tab. */ }
  })();
}
