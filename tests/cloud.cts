// Run with the Firestore emulator and tsx. Refuse any non-local destination.
import assert from "node:assert/strict";
import { initializeApp } from "firebase/app";
import { Bytes, doc, deleteDoc, setDoc, connectFirestoreEmulator, getFirestore, terminate } from "firebase/firestore";

async function check() {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  assert.match(host ?? "", /^127\.0\.0\.1:\d+$/);
  const app = initializeApp({ projectId: "demo-bookworm" }, "bookworm");
  const db = getFirestore(app);
  connectFirestoreEmulator(db, "127.0.0.1", Number(host!.split(":")[1]));
  try {
    const { connectVault, newCode, rotateVault, replacesVault } = require("../src/lib/client/vault.ts");
    const code = newCode();
    const first = await connectVault(code, true);
    const second = await connectVault(code);
    const hash = "a".repeat(64);
    await first.ensure(hash);
    const address = Buffer.from(await crypto.subtle.digest("SHA-256", Buffer.from(code,"hex"))).toString("hex");
    for (const path of ["books/legacy", "books/legacy/chunks/0", "reading/not-a-digest"]) {
      await assert.rejects(setDoc(doc(db, "vaults/" + address + "/" + path), {
        box: Bytes.fromUint8Array(new Uint8Array(64)),
      }), { code: "permission-denied" });
    }
    assert.deepEqual(await first.legacyBooks(), []);
    const createdAt = new Date().toISOString();
    const mark = { id: crypto.randomUUID(), type: "bookmark", data: {}, page: 1, color: "#112233", createdAt };
    await first.saveAnnotation(hash, { ...mark, data: { quote: "private", prefix: "book", suffix: "text" } });
    await first.saveProgress(hash, { lastPage: 4, lastOpenedAt: createdAt, title: "private" });
    const state = await second.getReading(hash);
    assert.deepEqual(state.progress, { lastPage: 4, lastOpenedAt: createdAt });
    assert.deepEqual(state.annotations[0].data, {});
    assert.deepEqual((await second.getReading("b".repeat(64))).annotations, []);
    const a = { ...mark, updatedAt: "2030-01-01T00:00:00Z", color: "#112244" };
    const b = { ...a, color: "#112255" };
    await Promise.all([first.saveAnnotation(hash, a, [createdAt]), second.saveAnnotation(hash, b, [createdAt])]);
    await second.saveAnnotation(hash, { ...mark, deletedAt: createdAt }, [createdAt]);
    const result = await first.getReading(hash);
    assert.deepEqual(result.annotations.map((m: typeof mark) => m.color).sort(), [a.color, b.color]);
    assert.ok(result.annotations.every((m: {deletedAt?: string}) => !m.deletedAt));
    assert.equal((await second.getReading(hash)).annotations.length, 2);
    const { revise, versionOf } = require("../src/lib/client/conflicts.ts");
    const original = { ...mark, id: crypto.randomUUID(), type: "note", data: { text: "seed", x: .3, y: .2 } };
    const edit = (source: typeof original, text: string) => revise(source, { ...source, data: { ...source.data, text } });
    const note = async () => (await first.getReading(hash)).annotations.find((m: typeof mark) => m.id === original.id);
    await first.saveAnnotation(hash, original);
    const left = edit(original, "first"), right = edit(original, "second");
    await first.saveAnnotation(hash, left, [createdAt]);
    assert.equal(await second.saveAnnotation(hash, right, [createdAt]), "copy");
    await second.saveAnnotation(hash, right, [createdAt]);
    assert.equal((await second.getReading(hash)).annotations.length, 4);
    assert.equal(await second.saveAnnotation(hash, revise(original, null), [createdAt]), "rejected");
    assert.equal((await note()).data.text, "first");
    const tombstone = revise(left, null);
    await first.saveAnnotation(hash, tombstone, [versionOf(left)]);
    const draft = edit(left, "delayed");
    for (let i = 0; i < 2; i++) {
      assert.equal(await second.saveAnnotation(hash, draft, [versionOf(left)]), "draft");
    }
    assert.ok((await note()).deletedAt);
    const history = await second.annotationHistory(hash, original.id);
    assert.equal(history.length, 3);
    const pending = history.find((v: {draft?: boolean}) => v.draft);
    assert.equal(pending.data.text, "delayed");
    const restore = edit(tombstone, pending.data.text);
    restore.deletedAt = null;
    assert.equal(await first.saveAnnotation(hash, restore, [versionOf(tombstone)], true), "write");
    assert.equal((await note()).data.text, "delayed");
    assert.equal(await second.saveAnnotation(hash, edit(original, "stale"), [createdAt], true), "rejected");
    assert.equal((await first.annotationHistory(hash, original.id)).length, 4);
    const before = await first.getReading(hash);
    const versions = await first.annotationHistory(hash, original.id);
    const other = "b".repeat(64);
    await first.ensure(other);
    const deleted = { ...mark, id: crypto.randomUUID(), deletedAt: createdAt };
    await first.saveAnnotation(other, deleted);
    const next = newCode();
    const legacy = async () => assert.fail("Unexpected legacy data");
    await assert.rejects(rotateVault(code, next, (done: number) => {
      if (done === 1) throw new Error("interrupted");
    }, legacy), /interrupted/);
    assert.deepEqual(await second.getReading(hash), before);
    await assert.rejects(second.saveProgress(hash, state.progress), { code: "permission-denied" });
    await assert.rejects(rotateVault(code, newCode(), () => {}, legacy));
    await rotateVault(code, next, () => {}, legacy);
    await rotateVault(code, next, () => {}, legacy);
    assert.ok(await replacesVault(code, next));
    assert.equal(await replacesVault(code, newCode()), false);
    await assert.rejects(connectVault(code));
    await assert.rejects(connectVault(code, true));
    await assert.rejects(second.getReading(hash), { code: "permission-denied" });
    await assert.rejects(second.saveProgress(hash, state.progress), { code: "permission-denied" });
    await assert.rejects(second.saveAnnotation(hash, mark), { code: "permission-denied" });
    await assert.rejects(second.annotationHistory(hash, original.id), { code: "permission-denied" });
    const rotated = await connectVault(next);
    assert.deepEqual(await rotated.getReading(hash), before);
    assert.deepEqual(await rotated.annotationHistory(hash, original.id), versions);
    assert.equal((await rotated.getReading(other)).annotations[0].deletedAt, createdAt);
    assert.notEqual(rotated.identify(hash), hash);
    await assert.rejects(deleteDoc(doc(rotated.reading, rotated.identify(hash))), { code: "permission-denied" });
    let current = next;
    for (const kind of ["history", "book", "all"]) {
      const replacement = newCode();
      let paths: string[] = [];
      const erase = { kind, hash, paths, save: async (p: string[]) => { paths = p; } };
      const offline = await connectVault(current);
      await assert.rejects(rotateVault(current, replacement, () => {}, legacy, {
        ...erase, save: async () => { throw Error("tab closed"); },
      }), /tab closed/);
      await rotateVault(current, replacement, () => {}, legacy, erase);
      assert.equal(await replacesVault(current, replacement), false);
      await assert.rejects(offline.ensure(hash), {code:"permission-denied"});
      await assert.rejects(offline.saveAnnotation(hash, mark), {code:"permission-denied"});
      assert.ok(paths.length > 0);
      await rotateVault(current, replacement, () => {}, legacy, { ...erase, paths });
      await assert.rejects(connectVault(current));
      if (kind === "all") { await assert.rejects(connectVault(replacement)); break; }
      const checked = await connectVault(replacement);
      assert.deepEqual(await checked.annotationHistory(hash, original.id), []);
      if (kind === "history") assert.deepEqual(await checked.getReading(hash), before);
      else assert.deepEqual((await checked.getReading(hash)).annotations, []);
      assert.equal((await checked.getReading(other)).annotations[0].deletedAt, createdAt);
      current = replacement;
    }
    console.log("Scoped ID, live delete denial, erasure and retry OK");
    console.log("Rotation, interruption, retry, stale clients, tombstones and full history OK");
    console.log("Encrypted history, replay, stale deletion, late draft, guarded restore and restricted file writes OK");
  } finally { await terminate(db); }
}

check().catch(e => { console.error(e); process.exitCode = 1; });
