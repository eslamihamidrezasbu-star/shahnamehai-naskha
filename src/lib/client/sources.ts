import { openDB, type DBSchema } from "idb";
import { storageId } from "./storage";
import { extension, preference, type ImportItem } from "./importBooks";
import { packageDetails } from "./books";
import { translate as tr } from "./i18n";

type Directory = FileSystemDirectoryHandle & {
  entries(): AsyncIterableIterator<[string, FileSystemHandle]>;
  queryPermission(): Promise<PermissionState>;
  requestPermission(): Promise<PermissionState>;
};
export type Folder = { id: string; kind: "folder" | "calibre"; name: string; handle: Directory };
export type Source = Folder | { id: string; kind: "opds"; name: string; url: string };
interface Sources extends DBSchema {
  links: { key: [string, string]; value: Source };
  seen: { key: [string, string, string]; value: string | { fingerprint: string; identifier?: string } };
}

const connect = () => openDB<Sources>("bookworm-sources", 1, {
  upgrade(db) {
    db.createObjectStore("links");
    db.createObjectStore("seen");
  },
});
let connection: ReturnType<typeof connect> | undefined;
const database = () => connection ??= connect();
const range = (...prefix: string[]) => IDBKeyRange.bound([...prefix, ""], [...prefix, []]);

export async function listSources() {
  return (await database()).getAll("links", range(await storageId()));
}
export async function saveSource(source: Source) {
  await (await database()).put("links", source, [await storageId(), source.id]);
}
export async function unlink(source: Source) {
  const scope = await storageId();
  const tx = (await database()).transaction(["links", "seen"], "readwrite");
  await Promise.all([tx.objectStore("links").delete([scope, source.id]),
    tx.objectStore("seen").delete(range(scope, source.id)), tx.done]);
}
export function pickFolder() {
  return (window as unknown as { showDirectoryPicker(options: { mode: "read" }): Promise<Directory> })
    .showDirectoryPicker({ mode: "read" });
}

const rank = (handle: FileSystemFileHandle) => preference.indexOf(handle.name.match(extension)![1].toLowerCase());

export async function folderFile(source: Folder, path: string) {
  const names = path.split("/");
  const file = names.pop()!;
  let dir: FileSystemDirectoryHandle = source.handle;
  for (const name of names) dir = await dir.getDirectoryHandle(name);
  return (await dir.getFileHandle(file)).getFile();
}

async function readDetails(handle: FileSystemFileHandle) {
  const opf = await handle.getFile();
  if (opf.size > 4 * 1024 * 1024) return;
  const xml = new DOMParser().parseFromString(await opf.text(), "application/xml");
  if (xml.querySelector("parsererror") || !xml.getElementsByTagNameNS("*", "metadata").length) return;
  return packageDetails(xml);
}

// Parse only changed OPFs for preview. Defer books and covers to the import queue.
export async function scanFolder(source: Folder, interactive: boolean, signal: AbortSignal) {
  const permission = interactive ? await source.handle.requestPermission() : await source.handle.queryPermission();
  if (permission !== "granted") throw new Error(tr("Нужен доступ к папке. Нажмите «Проверить»."));
  const scope = await storageId();
  const db = await database();
  const tx = db.transaction("seen");
  const keyRange = range(scope, source.id);
  const [keys, stamps] = await Promise.all([tx.store.getAllKeys(keyRange), tx.store.getAll(keyRange)]);
  const seen = new Map(keys.map((key, i) => [key[2], stamps[i]]));
  const items: ImportItem[] = [];
  const missing = new Set(source.kind === "calibre" ? seen.keys() : []);
  const identifiers = new Set<string>();
  const present = new Set<string>();
  for (const record of seen.values()) {
    if (typeof record !== "string" && record.identifier) identifiers.add(record.identifier);
  }
  async function walk(dir: Directory, path: string) {
    const files: FileSystemFileHandle[] = [];
    let cover: FileSystemFileHandle | undefined;
    let opf: FileSystemFileHandle | undefined;
    for await (const [name, handle] of dir.entries()) {
      signal.throwIfAborted();
      if (name.startsWith(".")) continue;
      if (handle.kind === "directory") await walk(handle as Directory, path + name + "/");
      else if (extension.test(name)) files.push(handle as FileSystemFileHandle);
      else if (name.toLowerCase() === "cover.jpg") cover = handle as FileSystemFileHandle;
      else if (name.toLowerCase() === "metadata.opf") opf = handle as FileSystemFileHandle;
    }
    const alternatives: { format: string; path: string; size: number; modified: number }[] = [];
    if (source.kind === "calibre" && opf && files.length > 1) {
      files.sort((a,b) => rank(a) - rank(b));
      for (const handle of files) {
        const file = await handle.getFile();
        alternatives.push({ format: preference[rank(handle)], path: path + handle.name,
          size: file.size, modified: file.lastModified });
      }
      files.length = 1;
    }
    for (const handle of files) {
      signal.throwIfAborted();
      const name = path + handle.name;
      missing.delete(name);
      const file = await handle.getFile();
      const calibre = source.kind === "calibre";
      const stamp = [file.size + "/" + file.lastModified];
      if (calibre) {
        for (const sidecar of [opf, cover]) {
          const info = await sidecar?.getFile();
          stamp.push(info ? info.size + "/" + info.lastModified : "-");
        }
      }
      if (alternatives.length) stamp.push(JSON.stringify(alternatives));
      const fingerprint = stamp.join("|");
      const record = seen.get(name);
      if ((typeof record === "string" ? record : record?.fingerprint) === fingerprint) {
        if (typeof record !== "string" && record?.identifier) present.add(record.identifier);
        continue;
      }
      const details = calibre && opf ? await readDetails(opf).catch(() => undefined) : undefined;
      const identifier = details?.publication?.identifier;
      if (identifier) present.add(identifier);
      const formatSource = alternatives.length ? { sourceId: source.id, identifier, choices: alternatives } : undefined;
      const item: ImportItem = {
        name, details, formatSource, size: file.size, author: details?.author,
        sourceId: calibre ? source.id : undefined,
        update: calibre && (!!record || !!identifier && identifiers.has(identifier)),
        cover: calibre && cover ? () => cover.getFile() : undefined,
        load: async () => ({
          file: await handle.getFile(),
          details,
        }),
        imported: async () => {
          const value = calibre ? { fingerprint, identifier } : fingerprint;
          await db.put("seen", value, [scope, source.id, name]);
        },
      };
      if (formatSource) {
        item.formats = alternatives.map(choice => ({
          ...item, name: choice.path, size: choice.size,
          load: async () => ({ file: await folderFile(source, choice.path), details }),
        }));
      }
      items.push(item);
    }
  }
  await walk(source.handle, "");
  for (const path of missing) {
    const record = seen.get(path);
    if (typeof record !== "string" && record?.identifier && present.has(record.identifier))
      missing.delete(path);
  }
  return { items: items.sort((a,b) => a.name.localeCompare(b.name)), missing: [...missing] };
}
