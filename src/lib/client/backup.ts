import type { Annotation, BookMeta } from "../types";

export async function fingerprint(bytes: Uint8Array<ArrayBuffer>) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

export function canonical(value: unknown): string {
  return JSON.stringify(value, (_, v) => v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
}
const checksum = (value: unknown) => fingerprint(new TextEncoder().encode(canonical(value)));

export function portable(a: Annotation): Annotation {
  const { id, page, type, color, data, createdAt, updatedAt = createdAt, deletedAt = null } = a;
  return { id, page, type, color, data, createdAt, updatedAt, deletedAt };
}

export async function backup(book: BookMeta, sha256: string, page: number, annotations: Annotation[]) {
  const payload = { format: "bookworm", schemaVersion: 2, bookId: book.id, title: book.title,
    author: book.author ?? "", sha256, pageCount: book.pageCount, page, annotations: annotations.map(portable) };
  return { ...payload, checksum: await checksum(payload) };
}

export async function downloadBackup(book: BookMeta, hash: string, page: number, marks: Annotation[]) {
  const data = await backup(book, hash, page, marks);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
  link.download = book.title.slice(0, 60) + ".bookworm.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const coordinate = (n: number) => Number.isFinite(n) && n >= 0 && n <= 1;
const pageOK = (n: number, count: number) => Number.isInteger(n) && n >= 1 && n <= count;
export function valid(a: Annotation, count: number) {
  if (!a || typeof a.id !== "string" || !uuid.test(a.id) || !pageOK(a.page, count) ||
    typeof a.color !== "string" || !/^#[\da-f]{6}$/i.test(a.color) ||
    typeof a.createdAt !== "string" || !Number.isFinite(Date.parse(a.createdAt))) return false;
  for (const stamp of [a.updatedAt, a.deletedAt]) {
    if (stamp != null && (typeof stamp !== "string" || !Number.isFinite(Date.parse(stamp)))) return false;
  }
  const d = a.data;
  if (!d || typeof d !== "object" || Array.isArray(d) || JSON.stringify(d).length > 200000) return false;
  if (![d.label, d.quote, d.text, d.prefix, d.suffix].every(v => v === undefined || typeof v === "string") ||
      ![d.x, d.y, d.width].every(v => v === undefined || coordinate(v)) ||
      (d.style !== undefined && d.style !== "wavy")) return false;
  if (d.wordRange !== undefined && !(Array.isArray(d.wordRange) && d.wordRange.length === 2 &&
      d.wordRange.every(n => Number.isSafeInteger(n) && n >= 0))) return false;
  if (d.points !== undefined && !(Array.isArray(d.points) && d.points.every(p =>
      Array.isArray(p) && p.length === 2 && p.every(coordinate)))) return false;
  if (d.rects !== undefined && !(Array.isArray(d.rects) && d.rects.every(r =>
      Array.isArray(r) && r.length === 4 && r.every(n => Number.isFinite(n) && n >= -0.1 && n <= 1.1)
      && r[2] >= 0 && r[3] >= 0))) return false;
  switch (a.type) {
    case "bookmark": return true;
    case "note": return d.x !== undefined && d.y !== undefined && typeof d.text === "string";
    case "pen": case "pencil": return !!d.points?.length;
    case "highlight": return !!(d.rects?.length || d.points?.length);
    case "underline": return !!d.rects?.length;
    default: return false;
  }
}

export async function parseBackup(raw: string) {
  const { checksum: expected, ...data } = JSON.parse(raw);
  const legacy = data.version === 1 && data.schemaVersion === undefined && expected === undefined;
  if (!legacy && (data.schemaVersion !== 2 || data.version !== undefined || expected !== await checksum(data)))
    throw new Error("Invalid checksum or version");
  if (data.format !== "bookworm" || typeof data.title !== "string" ||
      typeof data.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(data.sha256) ||
      !Number.isSafeInteger(data.pageCount) || !pageOK(data.page, data.pageCount) ||
      typeof data.bookId !== "string" || !uuid.test(data.bookId) || !Array.isArray(data.annotations) ||
      !data.annotations.every((a: Annotation) => valid(a, data.pageCount) &&
        (legacy || (typeof a.updatedAt === "string" && (a.deletedAt === null || typeof a.deletedAt === "string")))))
    throw new Error("Invalid backup");
  const marks: Annotation[] = data.annotations.map(portable);
  if (new Set(marks.map(a => a.id.toLowerCase())).size !== marks.length) throw new Error("Duplicate ID");
  return { hash: data.sha256 as string, count: data.pageCount as number, page: data.page as number,
    title: data.title as string, author: typeof data.author === "string" ? data.author : "", marks, legacy };
}

export function planRestore(data: Awaited<ReturnType<typeof parseBackup>>, book: BookMeta, hash: string,
  existing: Annotation[], allowDifferentEdition = false) {
  if (!hash || (!allowDifferentEdition && data.hash !== hash) || data.count !== book.pageCount)
    throw new Error("Different edition");
  const known = new Map(existing.map(a => [a.id, a]));
  const additions: Annotation[] = [];
  let conflicts = 0;
  for (const a of data.marks) {
    const old = known.get(a.id);
    if (!old) additions.push(a);
    else if (old.color !== a.color || old.page !== a.page || old.type !== a.type ||
      !!old.deletedAt !== !!a.deletedAt || canonical(old.data) !== canonical(a.data)) conflicts++;
  }
  return { additions, conflicts, page: data.page };
}

export async function restore(raw: string, book: BookMeta, hash: string, existing: Annotation[]) {
  return planRestore(await parseBackup(raw), book, hash, existing);
}
