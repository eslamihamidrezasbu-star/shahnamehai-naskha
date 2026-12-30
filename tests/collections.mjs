// Run after npm run build:pages. Use a disposable Chrome profile and its private file system.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

const browser = await chromium.launch({ channel: "chrome", args: ["--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1100, height: 750 }, reducedMotion: "reduce" });
page.on("dialog", dialog => dialog.accept());
const base = "https://localhost/bookworm/";
const mime = { js: "text/javascript", mjs: "text/javascript", css: "text/css", html: "text/html",
  txt: "text/x-component", wasm: "application/wasm", woff2: "font/woff2", png: "image/png", webp: "image/webp" };
const errors = [];
page.on("pageerror", e => errors.push(e.message));
page.setDefaultTimeout(12000);
const button = name => page.getByRole("button", { name, exact: true });
const click = name => button(name).click();
const fixture = {
  "/calibre/opds": '<feed xmlns="http://www.w3.org/2005/Atom"><title>City Library</title><entry><title>Stories</title><link href="shelf" type="application/atom+xml" rel="subsection"/></entry></feed>',
  "/calibre/shelf": `<feed xmlns="http://www.w3.org/2005/Atom"><title>Fiction</title>
    <entry><title>Cloud</title><author><name>Rin</name></author><id>urn:uuid:abc123</id><publisher><name>North</name></publisher><summary>Clouds overhead</summary>
    <category term="Weather"/><category scheme="custom_column:rating" term="rating" label="Five"/>
    <category scheme="http://calibre.kovidgoyal.net/2009/metadata#series" label="Sky [1]"/>
    <link href="https://images.invalid/cover" type="image/jpeg" rel="http://opds-spec.org/image"/>
    <link href="/cloud.epub" type="application/epub+zip" rel="http://opds-spec.org/acquisition"/>
    <link href="/cloud" type="text/plain" rel="http://opds-spec.org/acquisition/open-access"/></entry>
    <link rel="next" href="/more"/></feed>`,
  "/more": JSON.stringify({ metadata: { title: "More" }, groups: [{ publications: [
    { metadata: { title: "Ocean", author: { name: "Aria" }, belongsTo: { series: [{ name: "Tides", position: 2 }] } },
      images: [{ href: "/calibre/cover.png", type: "image/png" }],
      links: [{ rel: "http://opds-spec.org/acquisition", href: "/ocean.txt" }] },
    { metadata: { title: "Unavailable" }, links: [{ rel: "http://opds-spec.org/acquisition/buy", href: "/buy.txt" }] },
  ] }] }),
  "/invalid": "not a feed", "/cloud": "In the sky.\n".repeat(40), "/ocean.txt": "Along the shore.\n".repeat(55),
};
const cover = Buffer.from(await page.evaluate(() => {
  const canvas = document.createElement("canvas");
  canvas.getContext("2d").fillRect(0, 0, 80, 120);
  return canvas.toDataURL().split(",")[1];
}), "base64");
const requests = [];
await page.route("**/*", async route => {
  const url = new URL(route.request().url());
  const auth = (await route.request().allHeaders()).authorization;
  if (url.pathname.startsWith("/calibre/") || ["/cloud", "/more", "/ocean.txt", "/cover"].includes(url.pathname)) {
    requests.push([url.pathname, auth]);
    if (url.pathname === "/cover") return route.fulfill({ status: 404, headers: { "Access-Control-Allow-Origin": "*" } });
    if (!auth) return route.fulfill({ status: 401 });
  }
  if (url.pathname === "/calibre/cover.png") return route.fulfill({ body: cover, contentType: "image/png" });
  const denied = url.pathname.match(/^\/(401|403|404)(?:\/opds)?$/);
  if (denied) return route.fulfill({ status: Number(denied[1]), body: "" });
  if (Object.hasOwn(fixture, url.pathname)) return route.fulfill({ body: fixture[url.pathname], contentType: "text/plain" });
  if (!url.href.startsWith(base)) return route.abort();
  const path = url.pathname.slice("/bookworm/".length) || "index.html";
  const body = await readFile("site/out/" + path).catch(() => null);
  return route.fulfill(body ? { body, contentType: mime[path.split(".").at(-1)] || "application/octet-stream" } : { status: 404 });
});
await page.addInitScript(() => {
  window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle("My Calibre", { create: true });
  window.writeBookFile = async (name, text) => {
    const dir = await (await window.showDirectoryPicker()).getDirectoryHandle("Author", { create: true });
    const file = await dir.getFileHandle(name, { create: true });
    const writer = await file.createWritable();
    await writer.write(text);
    await writer.close();
  };
});
try {
  await page.goto(base);
  await button("Add sample book").waitFor();
  if (await button("Sync devices").count()) {
    await click("Sync devices");
    await page.getByText(/Collections, series, genres and tags stay on this device/).waitFor();
    await page.keyboard.press("Escape");
  }
  await click("Sources");
  const readOnly = page.getByText("Bookworm imports from Calibre but does not write back.");
  await readOnly.waitFor();
  const address = page.getByLabel("Catalog URL");
  async function expectFailure(url, message) {
    await address.fill(url);
    await click("Connect");
    await page.getByRole("alert").filter({ hasText: message }).waitFor();
    assert.equal(await button("Disconnect source").count(), 0);
  }
  await expectFailure("https://localhost/403", /HTTP 403/);
  await expectFailure("https://localhost/404", /HTTP 404/);
  await expectFailure("https://catalog.invalid/feed", /CORS/);
  await expectFailure("http://catalog.invalid/feed", /HTTP request from an HTTPS page/);
  await page.getByLabel("Calibre server").check();
  await readOnly.waitFor();
  await expectFailure("https://localhost/401", /requires authentication .*HTTP 401/);
  async function signIn() {
    await page.getByLabel("Username").fill("reader");
    await page.getByLabel("Password", { exact: true }).fill("tést");
  }
  await address.fill("http://catalog.invalid/");
  await signIn();
  await click("Connect");
  await page.getByRole("alert").filter({ hasText: "Use HTTPS or localhost" }).waitFor();
  await address.fill("https://localhost/calibre/");
  await signIn();
  await click("Connect");
  await click("Stories");
  await page.getByText("Cloud.epub").waitFor();
  await click("Next page");
  await page.getByText("Ocean.txt").waitFor();
  assert.equal(await page.getByRole("checkbox").count(), 1);
  await click("Select all · 1");
  await click("Add · 1");
  await page.getByRole("heading", { name: "Ocean" }).waitFor();
  await page.getByText(/Tides № 2/).waitFor();
  await click("Sources");
  await page.getByText("City Library").click();
  await page.getByRole("alert").filter({ hasText: /HTTP 401/ }).waitFor();
  await signIn();
  await click("Connect");
  await click("Stories");
  await page.getByLabel("Format · Cloud.epub").selectOption({ label: "TXT" });
  await page.getByText("Book details", { exact: true }).click();
  await page.getByText("Clouds overhead").waitFor();
  await page.getByText("Cloud.txt").click();
  await click("Add · 1");
  await page.getByRole("heading", { name: "Cloud" }).waitFor();
  assert.ok(requests.some(([path, auth]) => path === "/cover" && !auth));
  assert.ok(requests.filter(([, auth]) => auth).every(([path, auth]) =>
    path !== "/cover" && auth === "Basic " + Buffer.from("reader:tést").toString("base64")));
  const books = () => page.evaluate(async () => {
    const db = await new Promise(resolve => {
      const req = indexedDB.open("bookworm-library");
      req.onsuccess = () => resolve(req.result);
    });
    const query = db.transaction("books").objectStore("books").getAll();
    const result = await new Promise(resolve => { query.onsuccess = () => resolve(query.result); });
    db.close();
    return result;
  });
  assert.ok((await books()).find(b => b.title === "Ocean").coverJpeg.startsWith("data:image/jpeg"));
  const cloud = (await books()).find(b => b.title === "Cloud");
  assert.deepEqual(cloud.tags, ["Weather"]);
  assert.equal(cloud.publication.custom, "rating: Five");
  assert.equal(cloud.publication.identifier, "abc123");
  assert.equal(cloud.publication.publisher, "North");
  console.log("Calibre server, scoped Basic auth, XML and JSON navigation, format selection, metadata and covers");
  await page.evaluate(async () => {
    await window.writeBookFile("metadata.opf", '<package><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>River</dc:title><dc:creator>Rin</dc:creator><dc:subject>Travel</dc:subject><meta name="calibre:series" content="Tides"/><meta name="calibre:series_index" content="1"/></metadata></package>');
    await window.writeBookFile("a.txt", "On the water.\n".repeat(40));
  });
  await click("Sources");
  await click("Calibre folder");
  await page.getByText("Author/a.txt").click();
  await readOnly.waitFor();
  await click("Add · 1");
  await page.getByRole("heading", { name: "River" }).waitFor();
  await page.reload();
  await click("Sources");
  await page.getByText("My Calibre").click();
  await page.getByText("No new books").waitFor();
  const river = (await books()).find(b => b.title === "River");
  await page.evaluate(async () => {
    await window.writeBookFile("metadata.opf", '<package><metadata xmlns:dc="urn:dc" xmlns:opf="urn:opf"><dc:title>River</dc:title><dc:creator>Rina</dc:creator><dc:identifier opf:scheme="uuid">river-id</dc:identifier><dc:identifier opf:scheme="ISBN">1234567890</dc:identifier><dc:subject>Travel</dc:subject><meta name="calibre:series" content="Tides"/><meta name="calibre:series_index" content="1"/></metadata></package>');
  });
  await click("Check now");
  await page.getByText("Changes in Calibre").click();
  await click("Add · 1");
  await page.getByText(/Rina/).first().waitFor();
  const updated = (await books()).find(b => b.id === river.id);
  assert.equal(updated.author, "Rina");
  assert.equal(updated.publication.identifier, "river-id");
  assert.equal(updated.publication.isbn, "1234567890");
  await click("Sources");
  await page.getByText("My Calibre").click();
  await page.getByText("No new books").waitFor();
  await page.evaluate(async () => {
    const db = await new Promise(resolve => {
      const req = indexedDB.open("bookworm-library");
      req.onsuccess = () => resolve(req.result);
    });
    const store = db.transaction("books", "readwrite").objectStore("books");
    const query = store.getAll();
    query.onsuccess = () => {
      const book = query.result.find(b => b.title === "River");
      store.put({ ...book, author: "Local author", lastPage: 2 }, book.id);
    };
    db.close();
    const canvas = document.createElement("canvas");
    canvas.getContext("2d").fillRect(0, 0, 80, 120);
    await window.writeBookFile("cover.jpg", await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg")));
  });
  await click("Check now");
  await page.getByText("Changes in Calibre").click();
  await click("Add · 1");
  await page.getByRole("heading", { name: "River" }).waitFor();
  await page.getByText(/Book details updated/).waitFor();
  const refreshed = (await books()).find(b => b.id === river.id);
  assert.ok(refreshed.coverJpeg.startsWith("data:image/jpeg"));
  assert.equal(refreshed.author, "Local author");
  assert.equal(refreshed.lastPage, 2);
  await click("Sources");
  await page.getByText("My Calibre").click();
  await page.getByText("No new books").waitFor();
  await page.evaluate(async () => {
    const directory = await (await window.showDirectoryPicker()).getDirectoryHandle("Author");
    await directory.removeEntry("a.txt");
  });
  await click("Check now");
  await page.getByText("Missing from folder: 1").waitFor();
  assert.equal((await books()).length, 3);
  await page.evaluate(async () => {
    await window.writeBookFile("second.fb2", "<FictionBook><description><title-info><genre>history</genre><book-title>New</book-title></title-info></description><body><p>New volume</p></body></FictionBook>");
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.getByText("Author/second.fb2").waitFor();
  await page.getByText("Changes in Calibre").waitFor();
  assert.equal(await page.getByText("Missing from folder: 1").count(), 0);
  await page.keyboard.press("Escape");
  console.log("OPF and cover refresh, local edits, progress, missing paths and identifier matching");
  await click("List view");
  await click("Edit · River");
  await page.locator('[name="collections"]').fill("Weekend, Shelf A");
  await page.locator('[name="genres"]').fill("Adventure");
  await click("Save");
  await page.getByText("Weekend · Shelf A · Adventure · #Travel").waitFor();
  await click("Collections");
  await page.getByLabel("Series", { exact: true }).selectOption("Tides");
  await click("Show books · 2");
  assert.deepEqual(await page.locator("li .text-lg").allTextContents(), ["River", "Ocean"]);
  await click("Collections");
  await click("Edit books together · 2");
  await page.getByLabel("Category").selectOption("tags");
  await page.getByPlaceholder("Title", { exact: true }).fill("Summer");
  await click("Save");
  await page.getByText(/#Summer/).first().waitFor();
  await page.reload();
  await click("List view");
  await click("Search");
  await page.locator("header input").fill("summer");
  await page.waitForFunction(() => document.querySelectorAll("li .text-lg").length === 2);
  for (const width of [320, 375, 520, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 740 });
    assert.ok(await page.locator("header").evaluate(el => el.scrollWidth <= el.clientWidth + 1), "toolbar width " + width);
  }
  await click("Search");
  await click("Sources");
  await page.getByLabel("Catalog URL").fill("https://localhost/invalid");
  await click("Connect");
  await page.getByRole("dialog").getByRole("alert").filter({ hasText: "Cannot read this OPDS catalog." }).waitFor();
  assert.equal(await button("Disconnect source").count(), 2);

  await page.getByRole("button", { name: /My Calibre/ }).locator("..").getByRole("button", { name: "Disconnect source" }).click();
  await page.getByText("My Calibre").waitFor({ state: "hidden" });
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("li .text-lg").count(), 3);

  // Large profile of metadata only. Exercise filtering without creating 1,000 book files.
  await page.evaluate(async () => {
    const db = await new Promise(resolve => {
      const request = indexedDB.open("bookworm-library");
      request.onsuccess = () => resolve(request.result);
    });
    const tx = db.transaction("books", "readwrite");
    const store = tx.objectStore("books");
    const query = store.getAll();
    query.onsuccess = () => {
      for (let i = 0; i < 1000; i++) {
        const id = "bulk" + i;
        store.put({ ...query.result[0], id, title: "Volume " + i, tags: ["Batch " + (i % 10)] }, id);
      }
    };
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = reject; });
    db.close();
    window.dispatchEvent(new Event("focus"));
  });
  await click("Show more · 100 / 1003");
  assert.equal(await page.locator("li .text-lg").count(), 200);
  await click("Collections");
  await page.getByLabel("Tags", { exact: true }).selectOption("Batch 7");
  await click("Show books · 100");
  assert.equal(await page.locator("li .text-lg").count(), 100);
  console.log("Invalid feed, unlinking a directory and filtering 1,003 local records");
  assert.deepEqual(errors, []);
  console.log("Edit, series filter and order, bulk tags, search, persistence and mobile toolbar");
} catch (e) {
  console.error(await page.locator("body").innerText(), errors);
  throw e;
} finally { await browser.close(); }
