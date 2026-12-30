import type { BookMeta } from "../types";
import { downloadBook, listBooks, patchBook } from "./api";
import { openBook } from "./books";
import { verifiedHash } from "./matching";
import { translate as tr } from "./i18n";

// A card owns metadata and references files by digest. Local database IDs
// can change on restore. Each reader still opens the original file record.
export function groupFormats(records: BookMeta[]) {
  const byHash = new Map(records.filter(b => !b.archivedAt && b.sha256).map(b => [b.sha256, b]));
  const owner = new Map<string, string>();
  const members = new Map<string, BookMeta[]>();
  const selected = new Map<string, BookMeta>();
  for (const book of records) {
    const group = [book];
    for (const hash of new Set(book.archivedAt ? [] : book.linkedHashes)) {
      const file = byHash.get(hash);
      if (!file || file === book || file.archivedAt || file.linkedHashes?.length || owner.has(file.id)) continue;
      owner.set(file.id, book.id);
      group.push(file);
    }
    members.set(book.id, group);
    selected.set(book.id, group.find(b => b.sha256 === book.preferredHash) ?? book);
  }
  const cards = records.filter(b => !owner.has(b.id)).map(book => {
    const file = selected.get(book.id)!;
    if (file === book) return book;
    const { lastPage, pageCount, lastOpenedAt, lastDevice } = file;
    return { ...book, lastPage, pageCount, lastOpenedAt, lastDevice };
  });
  return { cards, members, owner, selected };
}

// Older records predate the format field. Inspect them only on demand.
export async function identifyFormat(book: BookMeta) {
  if (book.format) return book.format;
  const doc = await openBook(await downloadBook(book, () => {}));
  try {
    await patchBook(book.id, { format: doc.format });
    return doc.format;
  } finally { await doc.pdf?.loadingTask.destroy().catch(() => {}); }
}

export async function linkFormat(cardId: string, fileId: string) {
  const records = (await listBooks()).filter(b => !b.archivedAt);
  const { members, owner } = groupFormats(records);
  const group = members.get(cardId);
  const file = records.find(b => b.id === fileId);
  if (!group || group[0].archivedAt || !file || file.archivedAt || file.id === cardId ||
      owner.has(cardId) || owner.has(fileId) || file.linkedHashes?.length)
    throw new Error(tr("Не удалось связать файлы."));
  const format = await identifyFormat(file);
  for (const member of group) {
    if (await identifyFormat(member) === format) throw new Error(tr("Этот формат уже есть в карточке."));
  }
  const hash = file.sha256 ?? await verifiedHash(file);
  if (!file.sha256) await patchBook(file.id, { sha256: hash });
  await patchBook(cardId, { linkedHashes: [...group.slice(1).map(b => b.sha256!), hash], preferredHash: hash });
}

export async function chooseFormat(card: BookMeta, file: BookMeta) {
  if (file.id !== card.id && (!file.sha256 || !card.linkedHashes?.includes(file.sha256))) return;
  await patchBook(card.id, { preferredHash: card.id === file.id ? undefined : file.sha256 });
}

export async function separateFormat(card: BookMeta, file: BookMeta) {
  const latest = (await listBooks()).find(b => b.id === card.id);
  if (!file.sha256 || !latest?.linkedHashes?.includes(file.sha256)) return;
  const linkedHashes = latest.linkedHashes.filter(h => h !== file.sha256);
  await patchBook(card.id, { linkedHashes,
    preferredHash: file.sha256 === latest.preferredHash ? undefined : latest.preferredHash });
}
