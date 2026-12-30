import type { BookMeta, Classification } from "../types";

export type BookDetails = Classification & Partial<Pick<BookMeta, "title" | "author" | "publication">>;
export const fields = ["collections", "series", "genres", "tags"] as const;
export type Field = typeof fields[number];
export type Filters = Partial<Record<Field, string>> & {
  reading?: "unread" | "reading" | "finished" | "";
  days?: string;
  name?: string;
};

export const keyOf = (s: string) => s.trim().normalize().toLowerCase();

export function labels(values: string[]) {
  const names = new Map<string, string>();
  for (const value of values) {
    for (const part of value.split(/[,;\n]/)) {
      const name = part.trim();
      const key = keyOf(name);
      if (key && !names.has(key)) names.set(key, name);
    }
  }
  return [...names.values()];
}

export function volume(value?: string | number | null) {
  if (value == null || !String(value).trim()) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function seriesLabel(b: Classification) {
  return b.series && b.seriesIndex != null ? b.series + " № " + b.seriesIndex : b.series;
}

export function values(b: Classification, field: Field) {
  return field === "series" ? (b.series ? [b.series] : []) : b[field] ?? [];
}

export function facets(books: Classification[], field: Field, language: string) {
  const counts = new Map<string, { name: string; count: number }>();
  for (const book of books) {
    for (const name of values(book, field)) {
      const key = keyOf(name);
      const entry = counts.get(key);
      if (entry) entry.count++;
      else counts.set(key, { name, count: 1 });
    }
  }
  const collator = new Intl.Collator(language, { numeric: true });
  return [...counts.values()].sort((a,b) => collator.compare(a.name, b.name));
}

export function matches(b: BookMeta, filters: Filters, query: string, now = Date.now()) {
  if (filters.reading) {
    const state = !b.lastOpenedAt ? "unread" : b.lastPage >= b.pageCount ? "finished" : "reading";
    if (filters.reading !== state) return false;
  }
  if (filters.days && Date.parse(b.createdAt) < now - Number(filters.days) * 86400000) return false;
  if (!fields.every(f => !filters[f] || values(b, f).some(v => keyOf(v) === keyOf(filters[f]!)))) return false;
  return !query || keyOf([b.title, b.author, b.publication?.isbn, b.publication?.publisher, ...fields.flatMap(f => values(b, f))].join(" ")).includes(query);
}

export function compareSeries(a: BookMeta, b: BookMeta, language: string) {
  return Number(!a.series) - Number(!b.series) ||
    keyOf(a.series ?? "").localeCompare(keyOf(b.series ?? ""), language) ||
    (a.seriesIndex ?? Infinity) - (b.seriesIndex ?? Infinity) || a.title.localeCompare(b.title, language);
}

export function changeGroup(book: Classification, field: Field, name: string, remove: boolean): Classification {
  if (field === "series") return keyOf(book.series ?? "") === keyOf(name)
    ? (remove ? { series: "", seriesIndex: null } : {})
    : (remove ? {} : { series: name, seriesIndex: null });
  const old = book[field] ?? [];
  return { [field]: remove ? old.filter(v => keyOf(v) !== keyOf(name)) : labels([...old, name]) };
}
