import type { BookMeta, CatalogField, CatalogChange } from "../types";
import { thumbnail } from "./coverArt";
import { listBooks, patchBook } from "./api";

export const fieldNames = {
  title: "Название", author: "Автор", isbn: "ISBN", publisher: "Издатель",
  published: "Дата издания", language: "Язык", description: "Описание", coverJpeg: "Обложка",
} satisfies Record<CatalogField, string>;
export type Edition = { title: string; author: string; path: string; work?: string };
export type Values = Partial<Record<CatalogField, string>>;

const clean = (s: unknown, max = 512) => typeof s === "string" ? s.trim().slice(0, max) : "";
let nextRequest = 0;
async function lookup(path: string, signal: AbortSignal) {
  const start = Math.max(nextRequest, Date.now());
  nextRequest = start + 1050;
  if (start > Date.now()) await new Promise(resolve => setTimeout(resolve, start - Date.now()));
  signal.throwIfAborted();
  const response = await fetch("https://openlibrary.org" + path, {
    credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  });
  if (!response.ok) throw new Error();
  return response.json();
}

export async function searchEditions(query: string, signal: AbortSignal) {
  const isbn = query.replace(/[\s-]/g, "");
  const params = new URLSearchParams({
    q: /^(?:\d{9}[\dXx]|\d{13})$/.test(isbn) ? "isbn:" + isbn : query,
    fields: "key,title,author_name,editions,editions.key,editions.title", limit: "6",
  });
  const data = await lookup("/search.json?" + params, signal);
  const results: Edition[] = [];
  for (const work of data.docs) {
    const edition = work.editions?.docs?.[0];
    const path = clean(edition?.key).replace(/^(OL\d+M)$/, "/books/$1");
    if (!/^\/books\/OL\d+M$/.test(path)) continue;
    results.push({ title: clean(edition.title || work.title, 240), author: clean(work.author_name?.join(", "), 120),
      path, work: /^\/works\/OL\d+W$/.test(work.key) ? work.key : undefined });
  }
  return results;
}

async function cover(id: number, signal: AbortSignal) {
  const response = await fetch("https://covers.openlibrary.org/b/id/" + id + "-M.jpg?default=false", {
    credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  });
  if (!response.ok || !response.body || !response.headers.get("content-type")?.startsWith("image/")) return;
  let size = 0;
  const stream = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      size += chunk.length;
      if (size > 8 * 1024 * 1024) throw new Error();
      controller.enqueue(chunk);
    },
  }));
  return thumbnail(await new Response(stream).blob());
}

export async function readEdition(entry: Edition, signal: AbortSignal): Promise<Values> {
  const record = await lookup(entry.path + ".json", signal);
  let description = clean(record.description?.value ?? record.description, 8000);
  if (!description && entry.work) {
    const work = await lookup(entry.work + ".json", signal).catch(() => null);
    description = clean(work?.description?.value ?? work?.description, 8000);
  }
  const id = record.covers?.[0];
  return {
    title: clean(record.title, 240) || entry.title, author: entry.author,
    isbn: clean(record.isbn_13?.[0] || record.isbn_10?.[0]),
    publisher: clean(record.publishers?.[0]), published: clean(record.publish_date),
    language: clean(record.languages?.[0]?.key).split("/").pop(), description,
    coverJpeg: Number.isSafeInteger(id) && id > 0 ? await cover(id, signal).catch(() => undefined) : undefined,
  };
}

export function value(book: BookMeta, key: CatalogField) {
  return (key === "title" || key === "author" || key === "coverJpeg" ? book[key] : book.publication?.[key]) ?? "";
}

// Recheck after the network request. Undo only values still owned by this change.
export async function writeChange(id: string, change: CatalogChange, undo = false) {
  const book = (await listBooks()).find(b => b.id === id);
  if (!book) throw new Error();
  const history = book.catalogHistory ?? [];
  if (undo && history[0]?.date !== change.date) throw new Error();
  const patch: Partial<BookMeta> = { publication: { ...book.publication } };
  for (const { key, before, after } of change.fields) {
    if (!Object.hasOwn(fieldNames, key)) throw new Error();
    const current = value(book, key);
    if (!undo && before !== current) throw new Error();
    if (undo && after !== current) continue;
    const next = undo ? before : after;
    if (key === "coverJpeg") patch.coverJpeg = next || undefined;
    else if (key === "title" || key === "author") patch[key] = next;
    else patch.publication![key] = next;
  }
  patch.catalogHistory = undo ? history.slice(1) : [change, ...history].slice(0, 5);
  await patchBook(id, patch);
}
