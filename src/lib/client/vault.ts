import { bookId } from "../bookId";
import { initializeApp, getApps } from "firebase/app";
import {
  Bytes, collection, doc, getDocFromServer as getDoc, getDocsFromServer as getDocs, getFirestore, onSnapshot,
  runTransaction, setDoc, writeBatch, serverTimestamp, type DocumentSnapshot, type DocumentReference,
} from "firebase/firestore";
const config = JSON.parse(process.env.NEXT_PUBLIC_BOOKWORM_FIREBASE || "null");
import type { Annotation, BookMeta } from "../types";
import { resolveWrite, type NoteVersion } from "./conflicts";
import { isHash, projectProgress, syncMark, type Progress } from "./reading";

const db = getFirestore(getApps().find(app => app.name === "bookworm") ?? initializeApp(config, "bookworm"));
const encoder = new TextEncoder();
const decoder = new TextDecoder();

const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
export const newCode = () => hex(crypto.getRandomValues(new Uint8Array(32)));
export const normalize = (value: string) => value.replace(/[\s-]/g, "").toLowerCase();
const digest = async (value: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
// A receipt can confirm a retry or a reconnect without revealing the new vault address.
const receipt = async (next: string) => hex(await digest("bookworm-rotation/v1/" + next));
const revoked = () => new Error("Код отозван. Подключитесь с новым кодом.");

async function open(code: string) {
  if (!/^[0-9a-f]{64}$/.test(code)) throw new Error("Проверьте код библиотеки. В нём должно быть 64 символа.");
  const secret = Uint8Array.from(code.match(/../g)!, s => parseInt(s, 16));
  const address = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", secret)));
  const key = await crypto.subtle.importKey("raw", secret, "AES-GCM", false, ["encrypt", "decrypt"]);
  const root = doc(db, "vaults", address);
  const legacy = collection(root, "books");
  const reading = collection(root, "reading");
  const ref = (hash: string) => {
    if (!isHash(hash)) throw new Error("Invalid SHA-256");
    return doc(reading, hash);
  };
  function params(path: string, iv: Uint8Array<ArrayBuffer>) {
    return { name: "AES-GCM", iv, additionalData: encoder.encode(path) };
  }
  async function seal(target: DocumentReference, value: unknown) {
    const bytes = encoder.encode(JSON.stringify(value));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = await crypto.subtle.encrypt(params(target.path, iv), key, bytes);
    const data = new Uint8Array(12 + cipher.byteLength);
    data.set(iv);
    data.set(new Uint8Array(cipher), 12);
    return { box: Bytes.fromUint8Array(data) };
  }
  async function unpack(snap: DocumentSnapshot) {
    if (!snap.exists()) throw new Error("Запись не найдена в облачной библиотеке.");
    const box: Uint8Array = snap.get("box").toUint8Array();
    return crypto.subtle.decrypt(params(snap.ref.path, box.slice(0,12)), key, box.slice(12));
  }
  async function read<T>(snap: DocumentSnapshot): Promise<T> {
    return JSON.parse(decoder.decode(await unpack(snap)));
  }
  async function put(target: DocumentReference, value: unknown) {
    await setDoc(target, await seal(target, value));
  }
  // Older vaults keep their original keys until an explicit rotation.
  let namespace = "";
  const marker = (seed: string) => "Bookworm/" + seed;
  async function verify(create: boolean) {
    if (create) await put(root, marker(newCode()));
    const snap = await getDoc(root);
    if (snap.get("revoked")) throw revoked();
    const value = snap.exists() ? await read<string>(snap) : "";
    if (value !== "Bookworm" && !/^Bookworm\/[a-f0-9]{64}$/.test(value)) throw new Error("Библиотека не найдена. Проверьте код.");
    namespace = value.slice(9);
  }
  const identify = (hash: string) => bookId(namespace, hash);
  async function ensure(hash: string) {
    const target = ref(hash);
    await runTransaction(db, async tx => {
      if (!(await tx.get(target)).exists())
        tx.set(target, await seal(target, { lastPage: 1, lastOpenedAt: null }));
    });
  }
  const marks = (hash: string) => collection(ref(hash), "marks");
  async function getReading(hash: string) {
    const [snap, notes] = await Promise.all([getDoc(ref(hash)), getDocs(marks(hash))]);
    const progress = snap.exists() ? projectProgress(await read<Progress>(snap)) : { lastPage: 1, lastOpenedAt: null };
    const annotations = await Promise.all(notes.docs.map(read<Annotation>));
    return { progress, annotations: annotations.sort((a,b) => a.createdAt.localeCompare(b.createdAt)) };
  }
  async function saveProgress(hash: string, progress: Progress) {
    await put(ref(hash), projectProgress(progress));
  }
  const history = (id: string, aid: string) => collection(doc(marks(id), aid), "history");
  async function annotationHistory(id: string, aid: string) {
    const snapshots = await getDocs(history(id, aid));
    return Promise.all(snapshots.docs.map(read<NoteVersion>));
  }
  async function importVersion(id: string, key: string, snapshot: NoteVersion) {
    const target = doc(history(id, snapshot.id), key);
    await runTransaction(db, async tx => {
      if (!(await tx.get(target)).exists()) tx.set(target, await seal(target, syncMark(snapshot)));
    });
  }
  async function saveAnnotation(id: string, a: Annotation, bases?: string[], restore = false) {
    a = syncMark(a);
    const target = doc(marks(id), a.id);
    return runTransaction(db, async tx => {
      const snap = await tx.get(target);
      const old = snap.exists() ? await read<Annotation>(snap) : undefined;
      const action = resolveWrite(old, a, bases, restore);
      if (action === "skip" || action === "rejected") return action;
      if (action === "copy" || action === "draft") {
        // A retried journal entry must not create another copy.
        const key = a.revision ?? crypto.randomUUID();
        const dest = doc(action === "copy" ? marks(id) : history(id, a.id), key);
        if (!(await tx.get(dest)).exists()) {
          const value = action === "copy" ? { ...a, id: key } : { ...a, draft: true };
          tx.set(dest, await seal(dest, value));
        }
        return action;
      }
      if (old) {
        const revision = doc(collection(target, "history"));
        tx.set(revision, await seal(revision, old));
      }
      tx.set(target, await seal(target, a));
      return action;
    });
  }

  // Read-only compatibility with the old file store. Only an explicit migration can remove it.
  const legacyBooks = async () => Promise.all((await getDocs(legacy)).docs.map(read<BookMeta>));
  async function legacyFile(book: BookMeta) {
    const bytes = new Uint8Array(book.size);
    const parent = doc(legacy, book.id);
    let offset = 0;
    for (let i = 0; i < book.chunkCount; i++) {
      const block = new Uint8Array(await unpack(await getDoc(doc(parent, "chunks", String(i)))));
      bytes.set(block, offset);
      offset += block.length;
    }
    if (offset !== book.size) throw new Error("Invalid size");
    return bytes;
  }
  async function legacyMarks(id: string) {
    const snapshots = await getDocs(collection(doc(legacy, id), "marks"));
    return Promise.all(snapshots.docs.map(read<Annotation>));
  }
  async function legacyHistory(id: string, aid: string) {
    const snapshots = await getDocs(collection(doc(legacy, id), "marks", aid, "history"));
    return Promise.all(snapshots.docs.map(read<NoteVersion>));
  }
  async function removeLegacy(book: BookMeta) {
    const batch = writeBatch(db);
    const parent = doc(legacy, book.id);
    for (let i = 0; i < book.chunkCount; i++) batch.delete(doc(parent, "chunks", String(i)));
    batch.delete(parent);
    await batch.commit();
  }
  function watch(hash: string, notify: () => void, error: () => void) {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => { clearTimeout(timer); timer = setTimeout(notify, 180); };
    const stop = [onSnapshot(ref(hash), refresh, error), onSnapshot(marks(hash), refresh, error)];
    return () => { clearTimeout(timer); stop.forEach(unsubscribe => unsubscribe()); };
  }
  return { root, reading, marks, history, seal, read, verify, identify, marker, seed: () => namespace,
    ensure: (hash: string) => ensure(identify(hash)),
    getReading: (hash: string) => getReading(identify(hash)),
    saveProgress: (hash: string, data: Progress) => saveProgress(identify(hash), data),
    annotationHistory: (hash: string, aid: string) => annotationHistory(identify(hash), aid),
    importVersion: (hash: string, key: string, snapshot: NoteVersion) => importVersion(identify(hash), key, snapshot),
    saveAnnotation: (hash: string, mark: Annotation, bases?: string[], restore?: boolean) =>
      saveAnnotation(identify(hash), mark, bases, restore),
    watch: (hash: string, notify: () => void, error: () => void) => watch(identify(hash), notify, error),
    legacyBooks, legacyFile, legacyMarks, legacyHistory, removeLegacy };
}

export async function replacesVault(previous: string, next: string) {
  const before = await open(previous);
  return (await getDoc(before.root)).get("revoked") === await receipt(next);
}

export async function isRetired(code: string) {
  return !!(await getDoc((await open(code)).root)).get("revoked");
}

export type Erasure = {
  kind: "all" | "history" | "book";
  hash?: string;
  save: (paths: string[]) => Promise<void>;
  paths: string[];
};

export async function checkErasure(code: string, kind: Erasure["kind"]) {
  await getDoc(doc(db, "bookwormFeatures", "eraseV1"));
  const current = await connectVault(code);
  if (kind !== "all" && (await current.legacyBooks()).length) throw Error("Transfer old files first");
}

async function purge(root: DocumentReference, paths: string[]) {
  for (let i = 0; i < paths.length; i += 200) {
    const batch = writeBatch(db);
    for (const path of paths.slice(i, i + 200)) {
      if (!path.startsWith(root.path + "/")) throw Error("Wrong scope");
      batch.delete(doc(db, path));
    }
    await batch.commit();
  }
}

// Freeze the source before enumerating it. The destination is private to this browser
// until every write is acknowledged. A retry reuses document IDs, including history.
export async function rotateVault(previous: string, next: string, progress: (done: number, total: number) => void,
  prepareLegacy: () => Promise<void>, erase?: Erasure) {
  if (erase) await getDoc(doc(db, "bookwormFeatures", "eraseV1"));
  if (previous === next) throw new Error("Неверный код");
  const from = await open(previous), to = await open(next);
  // An erase receipt must never trigger a device's ordinary profile migration.
  const proof = erase ? hex(await digest("bookworm/erase/v1/" + erase.kind + "/" + (erase.hash ?? "") + "/" + next)) : await receipt(next);
  const lock = Bytes.fromUint8Array(await digest(proof));
  const prior = await getDoc(from.root);
  if (prior.get("revoked")) {
    if (prior.get("revoked") !== proof) throw revoked();
    if (erase) await purge(from.root, erase.paths);
    if (erase?.kind !== "all") await to.verify(false);
    return;
  }
  await from.verify(false);
  const legacy = await from.legacyBooks();
  if (legacy.length && erase && erase.kind !== "all") throw Error("Transfer old files first");
  if (!erase && !prior.get("lock")?.isEqual(lock) && legacy.length) await prepareLegacy();
  const paths: string[] = [];

  const namespace = from.seed() || hex(await digest("bookworm/upgrade/" + next));
  const marker = await to.seal(to.root, to.marker(namespace));
  const resume = await runTransaction(db, async tx => {
    const old = await tx.get(from.root);
    if (old.get("revoked")) throw revoked();
    const target = await tx.get(to.root);
    if (target.exists()) {
      if (!old.get("lock")?.isEqual(lock) || target.get("revoked") ||
          await to.read<string>(target) !== to.marker(namespace)) throw new Error("Код уже используется");
    } else {
      if (erase?.kind !== "all") tx.set(to.root, marker);
    }
    tx.update(from.root, { lock, since: serverTimestamp() });
    return target.exists();
  });

  let batch = writeBatch(db), count = 0, size = 0;
  async function flush() {
    if (!count) return;
    await batch.commit();
    batch = writeBatch(db);
    count = size = 0;
  }
  async function copy(snap: DocumentSnapshot, dest: DocumentReference) {
    const data = await to.seal(dest, await from.read(snap));
    size += data.box.toUint8Array().length;
    batch.set(dest, data);
    if (++count >= 200 || size >= 6 * 1024 * 1024) await flush();
  }
  if (erase?.kind === "all") {
    for (const book of legacy) {
      const parent = doc(from.root, "books", book.id);
      for (let i = 0; i < book.chunkCount; i++) paths.push(doc(parent, "chunks", String(i)).path);
      for (const mark of (await getDocs(collection(parent, "marks"))).docs) {
        for (const item of (await getDocs(collection(mark.ref, "history"))).docs) paths.push(item.ref.path);
        paths.push(mark.ref.path);
      }
      paths.push(parent.path);
    }
  }
  const books = await getDocs(from.reading);
  progress(0, books.size);
  let done = 0;
  for (const book of books.docs) {
    const hash = book.id;
    const destHash = from.seed() ? hash : bookId(namespace, hash);
    const skip = erase?.kind === "all" || (erase?.kind === "book" && from.identify(erase.hash!) === hash);
    if (erase) paths.push(book.ref.path);
    if (!skip) await copy(book, doc(to.reading, destHash));
    const marks = await getDocs(from.marks(hash));
    const entries = marks.docs;
    for (let i = 0; i < entries.length; i += 8) {
      // Bound parallel history requests while preserving a single ordered write batch.
      const group = entries.slice(i, i + 8);
      const histories = await Promise.all(group.map(mark => getDocs(from.history(hash, mark.id))));
      for (const [index, mark] of group.entries()) {
        if (!skip) await copy(mark, doc(to.marks(destHash), mark.id));
        const revisions = histories[index];
        if (erase) {
          paths.push(mark.ref.path);
          for (const revision of revisions.docs) paths.push(revision.ref.path);
        }
        if (skip || erase?.kind === "history" || revisions.empty) continue;
        const target = to.history(destHash, mark.id);
        const existing = resume ? new Set((await getDocs(target)).docs.map(s => s.id)) : null;
        for (const revision of revisions.docs) {
          if (!existing?.has(revision.id)) await copy(revision, doc(target, revision.id));
        }
      }
    }
    await flush();
    progress(++done, books.size);
  }
  if (erase?.kind !== "all") await to.verify(false);
  if (erase) await erase.save(paths);
  await runTransaction(db, async tx => {
    const old = await tx.get(from.root);
    if (old.get("revoked") === proof) return;
    if (!old.get("lock")?.isEqual(lock)) throw revoked();
    tx.set(from.root, { revoked: proof });
  });
  if (erase) await purge(from.root, paths);
}

export async function connectVault(code: string, create = false) {
  const vault = await open(code);
  await vault.verify(create);
  return vault;
}
let active: { code: string; vault: ReturnType<typeof open> } | undefined;
export function currentVault(code: string) {
  if (active?.code !== code) active = { code, vault: connectVault(code).catch(error => { if (active?.code === code) active = undefined; throw error; }) };
  return active.vault;
}
