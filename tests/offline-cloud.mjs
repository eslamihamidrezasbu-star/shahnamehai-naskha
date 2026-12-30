// Run with a local Firestore emulator. Do not contact the configured production project.
import { createCipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright-core";

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? "", /^127\.0\.0\.1:\d+$/);
const port = Number(host.split(":")[1]);
const bundle = await build({
  stdin: { resolveDir: process.cwd(), contents: `
    import { initializeApp } from "firebase/app";
    import { getFirestore, connectFirestoreEmulator } from "firebase/firestore";
    const db = getFirestore(initializeApp({projectId:"demo-bookworm"}, "bookworm"));
    connectFirestoreEmulator(db, "127.0.0.1", ${port});
    window.modules = Promise.all([
      import("./src/lib/client/vault"), import("./src/lib/client/api"),
      import("./src/lib/client/journal"), import("./src/lib/client/migration"), import("./src/lib/client/libraryBackup"),
      import("./src/lib/client/rotation"), import("./src/lib/client/storage"), import("./src/lib/client/privacy"), import("./src/lib/client/erase")
    ]);
  ` },
  define: { "process.env.NEXT_PUBLIC_BOOKWORM_FIREBASE": '"null"', "process.env.NEXT_PUBLIC_BOOKWORM_PRIVATE": '"false"', "process.env.NEXT_PUBLIC_BOOKWORM_PROJECT": '"demo-bookworm"', "process.env.NEXT_PUBLIC_BOOKWORM_STATIC": '"true"', "process.env.NEXT_PUBLIC_BOOKWORM_PATH": '""' },
  bundle: true, write: false, platform: "browser",
});
const browser = await chromium.launch({ channel: "chrome" });
const timeout = setTimeout(() => browser.close(), 60000);
try {
  async function client() {
    const page = await (await browser.newContext()).newPage();
    await page.addInitScript(() => localStorage.setItem("bookworm.sync.permission.site", "demo-bookworm"));
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: "<title>Cloud</title>" });
      if (url.host === host) return route.continue();
      return route.abort();
    });
    await page.goto("http://" + host + "/");
    const load = () => page.addScriptTag({ content: bundle.outputFiles[0].text });
    await load();
    return { page, load };
  }
  const { page, load } = await client();
  const id = await page.evaluate(async () => {
    const [vault, copies] = await window.modules;
    const code = vault.newCode();
    localStorage.setItem("bookworm.cloud.v1", code);
    await vault.connectVault(code, true);
    const book = await copies.uploadBook(new Blob(["private text"]), {
      title: "Private title", color: "#992233", author: "Reader", pageCount: 12,
    }, () => {});
    return book.id;
  });
  const control = await page.context().newPage();
  await control.route("**/*", route => route.fulfill({ contentType:"text/html",body:"<title>Pause</title>" }));
  await control.goto("http://" + host + "/");
  await control.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(async id => {
    const [, api] = await window.modules;
    const remote = await api.service();
    const original = remote.watch;
    window.events = [];
    remote.watch = (...args) => {
      const off = original(...args);
      window.events.push("subscribed");
      return () => { off(); window.events.push("unsubscribed"); };
    };
    window.stopWatching = api.watchCloud(id, () => {}, () => {});
  }, id);
  await page.waitForFunction(() => window.events.length === 1);
  await control.evaluate(async () => (await window.modules)[7].pauseSync());
  await page.waitForFunction(() => window.events.length === 2);
  assert.deepEqual(await page.evaluate(async () => {
    window.stopWatching();
    return [window.events, (await window.modules)[7].authorized()];
  }), [["subscribed","unsubscribed"],false]);
  await control.close();
  await page.evaluate(() => localStorage.setItem("bookworm.sync.permission.site", "demo-bookworm"));
  console.log("Other tab pause unsubscribed real Firestore listeners");
  await page.context().setOffline(true);
  assert.deepEqual(await page.evaluate(async id => {
    const [vault, copies, { createJournal }] = await window.modules;
    const code = localStorage.getItem("bookworm.cloud.v1");
    localStorage.setItem("bookworm.cloud.v1", vault.newCode());
    const foreign = await copies.listBooks();
    localStorage.setItem("bookworm.cloud.v1", code);
    const { book } = await copies.getBook(id);
    const bytes = await copies.downloadBook(book, () => {});
    await new Promise(asyncResolve => {
      void createJournal(id, failed => { if (failed) asyncResolve(); }, () => {}).then(({queue}) =>
        queue.add({key:"page",value:7}));
    });
    return [foreign.length, book.title, new TextDecoder().decode(await bytes.read(0, bytes.size))];
  }, id), [0, "Private title", "private text"]);
  await page.context().setOffline(false);
  await page.reload();
  await load();
  assert.deepEqual(await page.evaluate(async id => {
    const [vault, , {syncClosedBooks, createJournal}] = await window.modules;
    await syncClosedBooks(true);
    const cloud = await vault.currentVault(localStorage.getItem("bookworm.cloud.v1"));
    const [book] = await (await window.modules)[1].listBooks();
    const data = await cloud.getReading(book.sha256);
    const { edits } = await createJournal(id, () => {}, () => {});
    return [data.progress.lastPage, edits.length];
  }, id), [7, 0]);
  await page.context().setOffline(true);
  assert.equal(await page.evaluate(async id => (await (await window.modules)[1].getBook(id)).book.lastPage, id), 7);
  const code = await page.evaluate(() => localStorage.getItem("bookworm.cloud.v1"));
  const { page: other } = await client();
  assert.deepEqual(await other.evaluate(async code => {
    const [vault, api] = await window.modules;
    localStorage.setItem("bookworm.cloud.v1", code);
    const cloud = await vault.connectVault(code);
    const before = await api.listBooks();
    const add = body => api.uploadBook(new Blob([body]), {
      title: "Renamed", author: "Other", color: "#112233", pageCount: 12,
    }, () => {});
    const same = await add("private text");
    const different = await add("different content");
    return [before.length, same.title, same.lastPage, different.lastPage, (await cloud.legacyBooks()).length];
  }, code), [0, "Renamed", 7, 1, 0]);

  assert.deepEqual(await other.evaluate(async () => {
    const [, api, , , backups] = await window.modules;
    const [book] = (await api.listBooks()).filter(b => b.lastPage === 7);
    const saved = { id:crypto.randomUUID(),type:"note",data:{text:"my note",x:.1,y:.4,quote:"private passage"},
      color:"#112233",createdAt:new Date().toISOString(),page:7 };
    await api.saveAnnotation(book.id,saved);
    const password = "Test archive only";
    const archive = await backups.exportLibrary(password,()=>{});
    await api.deleteBook(book.id);
    const input = await backups.inspectLibrary(archive,password,()=>{});
    await input.restore(false,()=>{});
    const restored = (await api.listBooks()).find(b=>b.sha256 === book.sha256);
    const {annotations} = await api.getBook(restored.id);
    const remote = await (await api.service()).getReading(book.sha256);
    return [restored.lastPage,annotations.length,annotations[0].data.text,remote.annotations[0].data.quote ?? null,
      (await (await api.service()).legacyBooks()).length];
  }),[7,1,"my note",null,0]);

  // Seed the emulator only with a legacy encrypted fixture, which normal clients can no longer create.
  const key = Buffer.from(code, "hex");
  const digest = data => createHash("sha256").update(data).digest("hex");
  const old = randomUUID();
  const root = "vaults/" + digest(key) + "/books/" + old;
  async function fixture(path, value) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from(path));
    const bytes = Buffer.isBuffer(value) ? value : Buffer.from(JSON.stringify(value));
    const box = Buffer.concat([iv, cipher.update(bytes), cipher.final(), cipher.getAuthTag()]);
    const res = await fetch("http://" + host + "/v1/projects/demo-bookworm/databases/(default)/documents/" + path, {
      method:"PATCH", headers:{ Authorization:"Bearer owner", "Content-Type":"application/json" },
      body:JSON.stringify({fields:{box:{bytesValue:box.toString("base64")}}}),
    });
    assert.ok(res.ok, await res.text());
  }
  const original = Buffer.from("legacy local book");
  const createdAt = new Date().toISOString();
  await fixture(root,{id:old,title:"Previous",author:"Reader",sha256:digest(original),color:"#123456",createdAt,
    lastOpenedAt:createdAt,lastPage:3,pageCount:8,lastDevice:"test",size:original.length,chunkCount:1});
  await fixture(root + "/chunks/0",original);
  const mark = randomUUID();
  await fixture(root + "/marks/" + mark,{id:mark,type:"bookmark",page:3,data:{},color:"#123456",createdAt});
  assert.deepEqual(await other.evaluate(async () => {
    const [, api, , migration] = await window.modules;
    const old = await migration.migrateLibrary("legacy", () => {});
    const [book] = old;
    const data = await api.getBook(book.id);
    await migration.removeLegacyFiles(old);
    const cloud = await api.service();
    const bytes = await api.downloadBook(data.book, () => {});
    return [new TextDecoder().decode(await bytes.read(0, bytes.size)), data.annotations[0].type, data.book.lastPage,
      (await cloud.legacyBooks()).length, (await cloud.getReading(book.sha256)).annotations.length];
  }), ["legacy local book", "bookmark", 3, 0, 1]);
  console.log("Firestore local files, isolation, offline replay, renamed files, distinct hashes and legacy migration passed");
  // Rotate on a device missing one of the books. Another device has a pending offline edit.
  await page.evaluate(async id => {
    const [, api, {createJournal}] = await window.modules;
    await api.patchBook(id, { tags:["personal"] });
    await new Promise(resolve => {
      void createJournal(id, failed => { if (failed) resolve(); }, () => {}).then(({queue}) =>
        queue.add({key:"page",value:10}));
    });
  }, id);
  const remoteOnly = await other.evaluate(async () => {
    const [, api] = await window.modules;
    const book = (await api.listBooks()).find(b => b.lastPage === 1);
    await api.patchBook(book.id, {lastPage:5});
    await api.deleteBook(book.id);
    return book.sha256;
  });
  const next = await other.evaluate(async () => {
    const [, api,,,, rotation, storage] = await window.modules;
    const prefix = await storage.storageId();
    const before = (await api.listBooks()).map(b => b.id);
    const next = await rotation.rotateSyncCode(api.cloudCode(), () => {});
    if (prefix !== await storage.storageId() || JSON.stringify(before) !== JSON.stringify((await api.listBooks()).map(b=>b.id)))
      throw new Error("Device profile changed");
    return next;
  });
  assert.notEqual(next, code);
  await page.context().setOffline(false);
  await page.reload();
  await load();
  assert.deepEqual(await page.evaluate(async ({next, id, remoteOnly}) => {
    const [vault, api, journal,,, rotation] = await window.modules;
    const rejected = await vault.connectVault(api.cloudCode()).then(() => false, () => true);
    await rotation.connectCloudKey(next);
    api.setCloudCode(next);
    await journal.syncClosedBooks(true);
    const {book, annotations} = await api.getBook(id);
    const file = await api.downloadBook(book, () => {});
    const remote = await api.service();
    return [rejected, new TextDecoder().decode(await file.read(0, file.size)), book.tags, annotations[0].data.text,
      (await remote.getReading(book.sha256)).progress.lastPage, (await remote.getReading(remoteOnly)).progress.lastPage];
  }, {next, id, remoteOnly}), [true, "private text", ["personal"], "my note", 10, 5]);
  console.log("Rotation kept device profiles, pending edits and reading data for books missing on both devices");
  const hash = await page.evaluate(async id => (await (await window.modules)[1].getBook(id)).book.sha256, id);
  await page.context().setOffline(true);
  const deleted = await other.evaluate(async ({hash,next}) => {
    const [vault] = await window.modules;
    const replacement = vault.newCode();
    await vault.rotateVault(next, replacement, () => {}, async () => {}, {kind:"book",hash,paths:[],save:async()=>{}});
    return replacement;
  }, {hash,next});
  await page.context().setOffline(false);
  assert.deepEqual(await page.evaluate(async ({hash,deleted}) => {
    const [,api,journal,,,rotation] = await window.modules;
    await journal.syncClosedBooks(true);
    await rotation.connectCloudKey(deleted);
    api.setCloudCode(deleted);
    await journal.syncClosedBooks(true);
    return [(await api.listBooks()).length, (await (await api.service()).getReading(hash)).annotations.length];
  }, {hash,deleted}), [0,0]);
  console.log("Offline device reconnected without reviving erased annotations");
} finally { clearTimeout(timeout); await browser.close(); }
