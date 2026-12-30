import { MAX_FILE_SIZE, type BookMeta } from "../types";
import { patchBook, uploadBook } from "./api";
import { bookHash, source } from "./bookSource";
import { checkSpace, warnMobile } from "./capacity";
import { findByContent } from "./matching";
import { openBook } from "./books";
import { rememberCover, thumbnail } from "./coverArt";
import { COVER_COLORS, hashString } from "./textures";
import { translate as tr } from "./i18n";
import { labels, type BookDetails } from "./classification";

export const extension = /\.(pdf|epub|fb2|txt|cbz)$/i;
export const preference = ["epub", "fb2", "pdf", "cbz", "txt"];
export type ImportItem = {
  formats?: ImportItem[];
  formatSource?: BookMeta["formatSource"];
  size?: number;
  details?: BookDetails;
  update?: boolean;
  sourceId?: string;
  cover?: () => Promise<Blob>;
  name: string;
  author?: string;
  load: () => Promise<{ file: File; details?: BookDetails }>;
  imported?: () => Promise<void>;
};

export async function droppedBooks(data: DataTransfer) {
  // Capture entries before the original drop event ends.
  const files = Array.from(data.files);
  const entries = Array.from(data.items, item => item.webkitGetAsEntry?.());
  if (!entries.some(item => item?.isDirectory)) return files;
  const found: File[] = [];
  async function walk(entry: FileSystemEntry, nested: boolean) {
    if (entry.isFile) {
      if (!nested || extension.test(entry.name))
        found.push(await new Promise<File>((ok, fail) => (entry as FileSystemFileEntry).file(ok, fail)));
      return;
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    for (;;) {
      const children = await new Promise<FileSystemEntry[]>((ok, fail) => reader.readEntries(ok, fail));
      if (!children.length) return;
      for (const child of children) await walk(child, true);
    }
  }
  for (const entry of entries) if (entry) await walk(entry, false);
  return found;
}

function baseline(sourceId: string, book: BookDetails) {
  const { title, author, series, seriesIndex, tags } = book;
  return { sourceId, identifier: book.publication?.identifier, title, author, series, seriesIndex, tags };
}

// Only fields still matching the previous import belong to the source.
// Keep local edits, reading state and annotations independent of the catalog.
function refreshDetails(book: BookMeta, incoming: BookDetails, sourceId: string) {
  const old = book.importedFrom;
  const patch: BookDetails = {};
  const next = old ? { ...old } : baseline(sourceId, incoming);
  next.identifier ??= incoming.publication?.identifier;
  for (const key of ["title", "author"] as const) {
    if (!incoming[key]) continue;
    if (old ? book[key] === old[key] : !book[key]) patch[key] = incoming[key];
    next[key] = incoming[key];
  }
  if (incoming.series !== undefined) {
    if (book.series === old?.series && (book.seriesIndex ?? null) === (old?.seriesIndex ?? null)) {
      patch.series = incoming.series;
      patch.seriesIndex = incoming.seriesIndex ?? null;
    }
    next.series = incoming.series;
    next.seriesIndex = incoming.seriesIndex;
  }
  if (incoming.tags) {
    const current = book.tags ?? [];
    const previous = old?.tags ?? [];
    patch.tags = labels([...current.filter(t => !previous.includes(t)),
      ...incoming.tags.filter(t => !previous.includes(t) || current.includes(t))]);
    next.tags = incoming.tags;
  }
  return { ...patch, importedFrom: next, publication: { ...book.publication, ...publication(incoming) } };
}

function publication(details: BookDetails) {
  return Object.fromEntries(Object.entries(details.publication ?? {})
    .filter(([, value]) => typeof value === "string" && value.trim())
    .map(([key, value]) => [key, value.slice(0, key === "description" ? 8000 : 512)]));
}

export async function importBook(file: File, known: BookMeta[], shelf: string, progress: (p: number) => void,
  details: BookDetails = {}, item?: ImportItem, existingFormats?: Set<string>) {
  const format = file.name.match(extension)?.[1].toLowerCase() ?? (file.type === "application/pdf" ? "pdf" : null);
  if (!format) throw new Error(tr("Поддерживаются PDF, EPUB, FB2, TXT и CBZ."));
  if (!file.size) throw new Error(tr("Пустой файл"));
  if (file.size > MAX_FILE_SIZE) throw new Error(tr("Файл больше 300 МБ."));
  warnMobile(file.size);
  // An identical book needs no additional storage, even on a full device.
  const possibleMatch = known.some(book => book.size === file.size);
  if (!possibleMatch) await checkSpace(file.size);
  const input = source(file);
  const sha256 = await bookHash(input, (part, offset) => {
    progress(.1 * (offset + part.length) / file.size);
  });
  const match = await findByContent(known, sha256, file.size);
  const sourceId = item?.sourceId;
  const coverJpeg = await item?.cover?.().then(thumbnail).catch(() => undefined);
  if (match) {
    const sameSource = !match.importedFrom || match.importedFrom.sourceId === sourceId;
    const oldId = match.importedFrom?.identifier;
    const newId = details.publication?.identifier;
    if (sourceId && sameSource && (!oldId || !newId || oldId === newId)) {
      const patch = refreshDetails(match, details, sourceId);
      const restored = !!match.archivedAt;
      const result = await patchBook(match.id, { ...patch, format: match.format || format,
        formatSource: item?.formatSource, ...(coverJpeg ? { coverJpeg } : {}),
        ...(restored ? { archivedAt: null } : {}) });
      Object.assign(match, result.book);
      return { book: match, status: restored ? "restored" : "updated" } as const;
    }
    const status = match.archivedAt ? "restored" : "duplicate";
    if (match.archivedAt) {
      await patchBook(match.id, { archivedAt: null });
      match.archivedAt = null;
    }
    return { book: match, status } as const;
  }
  if (possibleMatch) await checkSpace(file.size);
  const doc = await openBook(input, format);
  try {
    if (existingFormats?.has(doc.format)) throw new Error(tr("Этот формат уже есть в карточке."));
    const name = file.name.replace(extension, "").replace(/_+/g, " ").trim() || file.name;
    const meta = doc.title;
    const title = details.title || (meta && meta.length > 2 && !/\\\d{3}|^microsoft|^untitled|\.(docx?|pdf|indd)$/i.test(meta) ? meta : name);
    const color = COVER_COLORS[hashString(title) % COVER_COLORS.length];
    progress(.25);
    const embedded: BookDetails = doc;
    const series = details.series || embedded.series;
    const author = details.author || doc.author || "";
    const seriesIndex = series ? (details.series ? details.seriesIndex : embedded.seriesIndex) : null;
    const book = await uploadBook(file, { sha256, title, author, format: doc.format,
      formatSource: item?.formatSource, pageCount: doc.numPages, color, shelf,
      series, seriesIndex, coverJpeg,
      publication: { ...publication(embedded), ...publication(details) },
      importedFrom: sourceId ? baseline(sourceId, { title, author, series, seriesIndex, tags: details.tags, publication: details.publication }) : undefined,
      collections: details.collections,
      genres: labels([...(details.genres ?? []), ...(embedded.genres ?? [])]),
      tags: labels([...(details.tags ?? []), ...(embedded.tags ?? [])]) },
      p => progress(.25 + p * .75));
    known.push(book);
    if (!coverJpeg) await rememberCover(book.id, doc);
    return { book, status: "added" } as const;
  } finally {
    await doc.pdf?.loadingTask.destroy().catch(() => {});
  }
}
