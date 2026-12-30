import { scanRange, type ScanCache } from "./scanCache";
import { newRevision, resolveWrite, type NoteVersion } from "./conflicts";
import { source } from "./bookSource";
import { openDB, type DBSchema } from "idb";
import type { Annotation, BookMeta, Classification } from "../types";

interface Library extends DBSchema {
  books: { key: string; value: BookMeta };
  files: { key: string | [string, string, number]; value: Blob };
  history: { key: [string, string, string]; value: NoteVersion };
  marks: { key: [string, string]; value: Annotation };
}
function connect() {
  return openDB<Library>("bookworm-library", 2, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        db.createObjectStore("books");
        db.createObjectStore("files");
        db.createObjectStore("marks");
      }
      if (oldVersion < 2) db.createObjectStore("history");
    },
    blocking(_, __, event) {
      (event.target as IDBDatabase).close();
      connection = undefined;
    },
  });
}
let connection: ReturnType<typeof connect> | undefined;
const library = () => connection ??= connect();
const range = (id: string) => IDBKeyRange.bound([id, ""], [id, "\uffff"]);

export const clearLocalHistory = async () => (await library()).clear("history");
const BAYSONGHORI_ID = "baysonghori-shahnameh-iiif";
const BAYSONGHORI_BASE =
  "https://iiif.archive.org/image/iiif/3/baysonghori%2FBaysonghori%20%D8%B4%D8%A7%D9%87%D9%86%D8%A7%D9%85%D9%87%20%D8%A8%D8%A7%DB%8C%D8%B3%D9%86%D9%82%D8%B1%DB%8C_jp2.zip%2FBaysonghori%20%D8%B4%D8%A7%D9%87%D9%86%D8%A7%D9%85%D9%87%20%D8%A8%D8%A7%DB%8C%D8%B3%D9%86%D9%82%D8%B1%DB%8C_jp2%2FBaysonghori%20%D8%B4%D8%A7%D9%87%D9%86%D8%A7%D9%85%D9%87%20%D8%A8%D8%A7%DB%8C%D8%B3%D9%86%D9%82%D8%B1%DB%8C_";

let seededOnce = false;
async function ensureShahnamehManuscripts() {
  if (seededOnce) return;
  seededOnce = true;
  try {
    const db = await library();
    const existing = await db.get("books", BAYSONGHORI_ID);
    if (existing) return;
    const manifestJson = JSON.stringify({
      shahnamehai_iiif: 1,
      title: "شاهنامهٔ بایسنقری",
      author: "حکیم ابوالقاسم فردوسی",
      totalPages: 696,
      rtlSpread: true,
      urlTemplate: `${BAYSONGHORI_BASE}{page4}.jp2/full/1100,/0/default.jpg`,
      coverUrl: `${BAYSONGHORI_BASE}0001.jp2/full/480,/0/default.jpg`,
    });
    const blob = new Blob([manifestJson], { type: "application/json" });
    const meta: BookMeta = {
      id: BAYSONGHORI_ID,
      title: "شاهنامهٔ بایسنقری",
      author: "حکیم ابوالقاسم فردوسی",
      format: "cbz",
      pageCount: 696,
      size: blob.size,
      chunkCount: 1,
      color: "#4a2c18",
      lastPage: 1,
      lastDevice: "",
      lastOpenedAt: null,
      createdAt: new Date().toISOString(),
      publication: {
        publisher: "کتابخانهٔ شاهنامه‌ای — بایگانی جهانی",
        published: "۸۰۹ خورشیدی (هرات)",
        language: "fa",
        description: "دست‌نویس نگارگری‌شدهٔ شاهنامهٔ بایسنقری با بارگذاری زنده و برگ‌به‌برگ.",
      },
    };
    const tx = db.transaction(["books", "files"], "readwrite");
    await Promise.all([
      tx.objectStore("files").put(blob, BAYSONGHORI_ID),
      tx.objectStore("books").put(meta, BAYSONGHORI_ID),
      tx.done,
    ]);
  } catch {
    seededOnce = false;
  }
}
export const listBooks = async () => { await ensureShahnamehManuscripts(); return (await library()).getAll("books"); };
export async function getBook(id: string) {
  const tx = (await library()).transaction(["books", "marks"]);
  const [book, annotations] = await Promise.all([
    tx.objectStore("books").get(id), tx.objectStore("marks").getAll(range(id)),
  ]);
  if (!book) throw new Error("Книга не найдена в этом браузере");
  return { book, annotations: annotations.sort((a,b) => a.createdAt.localeCompare(b.createdAt)) };
}

export async function patchBook(id: string, patch: Record<string, unknown>) {
  const tx = (await library()).transaction("books", "readwrite");
  const old = await tx.store.get(id);
  if (!old) throw new Error("Книга не найдена");
  const book = { ...old, ...patch, id };
  if (patch.lastPage !== undefined) book.lastOpenedAt = new Date().toISOString();
  await tx.store.put(book, id);
  await tx.done;
  return { book };
}

export async function deleteBook(id: string) {
  const tx = (await library()).transaction(["books", "files", "marks", "history"], "readwrite");
  await Promise.all([tx.objectStore("files").delete(id), tx.objectStore("files").delete(scanRange([id])), tx.objectStore("books").delete(id),
    tx.objectStore("history").delete(range(id)), tx.objectStore("marks").delete(range(id)), tx.done]);
}
export async function annotationHistory(id: string, aid: string) {
  return (await library()).getAll("history", IDBKeyRange.bound([id, aid, ""], [id, aid, "\uffff"]));
}

export async function importVersion(id: string, key: string, snapshot: NoteVersion) {
  const tx = (await library()).transaction("history", "readwrite");
  const address: [string, string, string] = [id, snapshot.id, key];
  if (!await tx.store.getKey(address)) await tx.store.add(snapshot, address);
  await tx.done;
}

export async function saveAnnotation(id: string, mark: Annotation, bases?: string[], restore = false) {
  const tx = (await library()).transaction(["marks", "history"], "readwrite");
  const marks = tx.objectStore("marks"), history = tx.objectStore("history");
  const old = await marks.get([id, mark.id]);
  const action = resolveWrite(old, mark, bases, restore);
  if (action === "write") {
    if (old?.type === "note") await history.add(old, [id, mark.id, newRevision()]);
    await marks.put(mark, [id, mark.id]);
  } else if (action === "draft") {
    await history.put({ ...mark, draft: true }, [id, mark.id, mark.revision ?? newRevision()]);
  } else if (action === "copy") {
    const key = mark.revision ?? newRevision();
    if (!await marks.getKey([id, key])) await marks.add({ ...mark, id: key }, [id, key]);
  }
  await tx.done;
  return action;
}

export async function uploadBook(file: Blob, meta: Classification & Pick<BookMeta, "title"|"author"|"pageCount"|"color"|"shelf" | "sha256" | "publication" | "coverJpeg" | "importedFrom" | "format" | "formatSource">,
  progress: (p: number) => void) {
  const book: BookMeta = { createdAt: new Date().toISOString(), lastPage: 1, lastOpenedAt: null, lastDevice: "",
    ...meta, id: newRevision(), size: file.size, chunkCount: 1 };
  const tx = (await library()).transaction(["books", "files"], "readwrite");
  await Promise.all([tx.objectStore("files").add(file, book.id),
    tx.objectStore("books").add(book, book.id), tx.done]);
  progress(1);
  return book;
}

export async function downloadBook(book: BookMeta, progress: (p: number) => void) {
  const file = await (await library()).get("files", book.id);
  if (!file) throw new Error("Файл книги не найден в браузере");
  if (file.size !== book.size) throw new Error("Invalid size");
  progress(1);
  return source(file);
}

export async function scanCache(id: string, hash: string): Promise<ScanCache> {
  const db = await library();
  const keys = await db.getAllKeys("files", scanRange([id, hash]));
  return {
    pages: new Set(keys.flatMap(key => typeof key === "string" ? [] : [key[2]])),
    async load(page) {
      return (await db.get("files", [id, hash, page]))?.text();
    },
    async save(page, json) {
      const tx = db.transaction("files", "readwrite");
      if (await tx.store.getKey(id)) {
        await Promise.all([tx.store.put(new Blob([json]), [id, hash, page]), tx.done]);
      }
    },
  };
}
