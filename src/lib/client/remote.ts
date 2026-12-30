"use client";

import { ServiceError, translate as tr } from "@/lib/client/i18n";
import type { WriteAction, NoteVersion } from "./conflicts";
import type { Annotation, BookMeta } from "@/lib/types";
import { isHash, syncMark, projectProgress, type Reading, type Progress } from "./reading";

import { authorized, savedCode, remember } from "./privacy";
import { bookId } from "../bookId";
const id = (hash: string) => bookId(libraryKey().slice(16), hash);
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateKey(previous = "") {
  const bytes = crypto.getRandomValues(new Uint8Array(previous.length === 32 ? 16 : 32));
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("") + previous.slice(16);
}

export function normalizeKey(raw: string) {
  const k = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return k.length === 16 || k.length === 32 ? k : null;
}

export function libraryKey() { return savedCode(); }
export const setLibraryKey = (key: string) => remember(key);
export const formatKey = (k: string) => k.match(/.{1,4}/g)?.join("-") ?? k;

export async function validateKey(key: string, previous: string) {
  if (process.env.NEXT_PUBLIC_BOOKWORM_STATIC === "true") throw Error("No server");
  return call<{ replaces: boolean }>("/api/sync-key", {
    headers: { "x-library-key": key, "x-previous-key": previous },
  });
}

export async function rotateKey(previous: string, next: string) {
  if (process.env.NEXT_PUBLIC_BOOKWORM_STATIC === "true") throw Error("No server");
  const result = await call<{ rotated: boolean }>("/api/sync-key", {
    ...json("POST", { next }), headers: { "content-type": "application/json", "x-library-key": previous },
  });
  if (!result.rotated) throw new Error("Rotation failed");
}

async function call<T>(url: string, init: RequestInit = {}): Promise<T> {
  if (process.env.NEXT_PUBLIC_BOOKWORM_STATIC === "true") throw Error("No server");
  if (url !== "/api/sync-key" && !authorized()) throw Error("Sync disabled");
  const res = await fetch(url, {
    ...init,
    cache: "no-store", mode: "same-origin", redirect: "error", referrerPolicy: "no-referrer",
    headers: { "x-library-key": libraryKey(), ...init.headers },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ServiceError(body?.error, res.status);
  }
  return res.json() as Promise<T>;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

const path = (hash: string) => {
  if (!isHash(hash)) throw new Error("Invalid SHA-256");
  return "/api/books/" + id(hash);
};
export const ensure = async (sha256: string) => {
  if (!isHash(sha256)) throw new Error("Invalid SHA-256");
  await call("/api/books", json("POST", { sha256: id(sha256) }));
};
export const getReading = (hash: string) => call<Reading>(path(hash));
export const saveProgress = (hash: string, progress: Progress) =>
  call(path(hash), json("PATCH", projectProgress(progress)));
export const annotationHistory = (hash: string, aid: string) =>
  call<NoteVersion[]>(path(hash) + "/annotations?aid=" + encodeURIComponent(aid));
export const importVersion = (hash: string, key: string, snapshot: NoteVersion) =>
  call(path(hash) + "/annotations", json("POST", { key, snapshot: syncMark(snapshot) }));
export const saveAnnotation = (hash: string, a: Annotation, bases?: string[], restore = false) =>
  call<{ action: WriteAction }>(path(hash) + "/annotations", json("PUT", { ...syncMark(a), bases, restore }))
    .then(result => result.action);

export async function eraseReading(kind: "all" | "history" | "book", next: string, hash?: string) {
  if (process.env.NEXT_PUBLIC_BOOKWORM_STATIC === "true" || !authorized()) throw Error("Sync disabled");
  if (kind === "all") await call("/api/sync-key", json("DELETE", { kind }));
  else {
    const result = await call<{ rotated: boolean }>("/api/sync-key", json("PATCH", { kind, next, id: hash ? id(hash) : undefined }));
    if (!result.rotated) throw Error("Deletion incomplete");
  }
}

// Old SQL installations can still export previously uploaded originals.
export const legacyBooks = () => call<{ books: BookMeta[] }>("/api/books").then(r => r.books);
export const removeLegacy = (book: BookMeta) =>
  call("/api/books/" + book.id, json("DELETE", { sha256: book.sha256 }));
export async function legacyFile(book: BookMeta) {
  const data = new Uint8Array(book.size);
  let offset = 0;
  for (let i = 0; i < book.chunkCount; i++) {
    if (!authorized()) throw Error("Sync disabled");
    const res = await fetch(`/api/books/${book.id}/chunks/${i}`, {
      cache: "no-store", mode: "same-origin", redirect: "error", referrerPolicy: "no-referrer",
      headers: { "x-library-key": libraryKey() },
    });
    if (!res.ok) throw new Error(tr("Не удалось загрузить файл книги"));
    const part = new Uint8Array(await res.arrayBuffer());
    data.set(part, offset);
    offset += part.length;
  }
  if (offset !== book.size) throw new Error("Invalid size");
  return data;
}

export const legacyMarks = (id: string) =>
  call<Reading>("/api/books/" + id).then(r => r.annotations);
export const legacyHistory = (id: string, aid: string) =>
  call<NoteVersion[]>("/api/books/" + id + "/annotations?aid=" + encodeURIComponent(aid));
