import type { BookMeta } from "../types";
import { keyOf, labels } from "./classification";

const normalize = (s: string) => keyOf(s).normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export const reasons = { hash: "SHA-256", source: "UUID", isbn: "ISBN", title: "Название и автор" };
type Match = { reason: keyof typeof reasons; left: BookMeta; right: BookMeta };

// Compare each group with an anchor, so a large batch of identically named
// scans never creates a quadratic list. Recompute after resolving a pair.
export function duplicates(books: BookMeta[]) {
  const matches = new Map<string, Match>();
  const groups = new Map<string, BookMeta[]>();
  for (const right of books) {
    if (right.archivedAt) continue;
    const source = right.importedFrom;
    const isbn = right.publication?.isbn?.replace(/[\s-]/g, "").toUpperCase();
    const title = normalize(right.title);
    const author = normalize(right.author).split(" ").sort().join(" ");
    const keys = {
      hash: right.sha256,
      source: source?.identifier && JSON.stringify([source.sourceId, source.identifier]),
      isbn: isbn && /^(?:\d{9}[\dX]|\d{13})$/.test(isbn) ? isbn : "",
      title: title && author && JSON.stringify([title, author]),
    };
    for (const reason of Object.keys(keys) as (keyof typeof reasons)[]) {
      if (!keys[reason]) continue;
      const group = reason + "/" + keys[reason];
      const candidates = groups.get(group) ?? [];
      const left = candidates.find(b => !b.distinctFrom?.includes(right.id) && !right.distinctFrom?.includes(b.id));
      candidates.push(right);
      groups.set(group, candidates);
      if (!left) continue;
      const pair = JSON.stringify([left.id, right.id]);
      if (!matches.has(pair)) matches.set(pair, { reason, left, right });
    }
  }
  return [...matches.values()];
}

export function combined(keep: BookMeta, other: BookMeta) {
  const publication = { ...keep.publication };
  for (const [key, value] of Object.entries(other.publication ?? {})) {
    if (value && !publication[key as keyof typeof publication]) Object.assign(publication, { [key]: value });
  }
  return {
    author: keep.author || other.author,
    series: keep.series || other.series,
    seriesIndex: keep.series ? keep.seriesIndex : other.seriesIndex,
    collections: labels([...(keep.collections ?? []), ...(other.collections ?? [])]),
    tags: labels([...(keep.tags ?? []), ...(other.tags ?? [])]),
    genres: labels([...(keep.genres ?? []), ...(other.genres ?? [])]),
    coverJpeg: keep.coverJpeg || other.coverJpeg, publication,
  };
}
