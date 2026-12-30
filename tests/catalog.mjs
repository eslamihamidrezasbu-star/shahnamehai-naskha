// Run after npm run build:pages. All catalog responses and files are fixtures.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

const browser = await chromium.launch({ channel: "chrome", args: ["--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1024, height: 768 }, reducedMotion: "reduce" });
page.setDefaultTimeout(10000);
const errors = [];
const requests = [];
page.on("pageerror", e => errors.push(e.message));
const base = "https://localhost/bookworm/";
const mime = { js: "text/javascript", mjs: "text/javascript", css: "text/css", html: "text/html",
  txt: "text/x-component", wasm: "application/wasm", woff2: "font/woff2", png: "image/png", webp: "image/webp" };
const click = name => page.getByRole("button", { name, exact: true }).click();
const dialog = page.getByRole("dialog");
const close = () => page.keyboard.press("Escape");
const cover = Buffer.from(await page.evaluate(() => document.createElement("canvas").toDataURL().split(",")[1]), "base64");
await page.route("**/*", async route => {
  const url = new URL(route.request().url());
  const headers = { "Access-Control-Allow-Origin": "*" };
  if (url.host === "covers.openlibrary.org") return route.fulfill({ headers, contentType: "image/png", body: cover });
  if (url.host === "openlibrary.org") {
    requests.push(url);
    if (url.pathname === "/search.json") return route.fulfill({ headers, json: { docs: [{
      title: "Tide", author_name: ["Rin"], editions: { docs: [{ key: "/books/OL12M", title: "New Tide" }] },
    }] } });
    if (url.pathname === "/books/OL12M.json") return route.fulfill({ headers, json: {
      title: "New Tide", publishers: ["North"], isbn_13: ["9780140328721"], publish_date: "2004",
      description: "Story", covers: [42], languages: [{ key: "/languages/eng" }],
    } });
  }
  if (!url.href.startsWith(base)) return route.abort();
  const path = url.pathname.slice("/bookworm/".length) || "index.html";
  const body = await readFile("site/out/" + path).catch(() => null);
  return route.fulfill(body ? { body, contentType: mime[path.split(".").at(-1)] || "application/octet-stream" } : { status: 404 });
});

async function books() {
  return page.evaluate(async () => {
    const db = await new Promise(resolve => {
      const request = indexedDB.open("bookworm-library");
      request.onsuccess = () => resolve(request.result);
    });
    const query = db.transaction("books").objectStore("books").getAll();
    const records = await new Promise(resolve => { query.onsuccess = () => resolve(query.result); });
    db.close();
    return records;
  });
}
try {
  await page.goto(base);
  await page.getByText("Add sample book").waitFor();
  await click("Sources");
  await dialog.getByText("OPDS catalog").waitFor();
  assert.equal(await dialog.getByText("Z-Library").count(), 0);
  assert.equal(await page.evaluate(() => performance.getEntriesByType("resource")
    .some(entry => entry.name.includes("/api/zlibrary"))), false);
  await close();
  await page.locator('input[type="file"]').first().setInputFiles(["Tide", "Other"].map(name => ({
    name: name + ".txt", mimeType: "text/plain", buffer: Buffer.from((name + " story\n").repeat(100)),
  })));
  await click("Done");
  await click("List view");
  await click("Edit · Tide");
  await dialog.locator('[name="author"]').fill("Rin");
  await dialog.locator('[name="tags"]').fill("Sea");
  await click("Save");
  await click("Collections");
  await dialog.getByLabel("Tags", { exact: true }).selectOption("Sea");
  await dialog.locator("select").last().selectOption("unread");
  await dialog.locator("input[type=number]").fill("30");
  await dialog.getByPlaceholder("Smart shelf name").fill("Next");
  await click("Save");
  await page.waitForFunction(() => document.querySelectorAll("li .text-lg").length === 1);
  await page.reload();
  await click("List view");
  await click("Collections");
  await click("Next · 1");
  await click("Edit · Tide");
  await dialog.locator('[name="tags"]').fill("Sky");
  await click("Save");
  await click("Collections");
  await dialog.getByText("Next · 0").waitFor();
  await click("Reset");
  console.log("Saved smart shelf survives reload and re-evaluates on edit");

  await click("Edit · Other");
  await dialog.locator('[name="title"]').fill("TIDE!");
  await dialog.locator('[name="author"]').fill("Rin");
  await dialog.locator('[name="tags"]').fill("Travel");
  await click("Save");
  await click("Collections");
  await click("Duplicates");
  await click("Different books");
  await click("Show hidden pairs");
  await dialog.locator("label").filter({ hasText: "TIDE!" }).click();
  page.once("dialog", d => d.accept());
  await click("Merge");
  await dialog.getByText("Restore to shelf · Tide", { exact: true }).waitFor();
  const after = await books();
  assert.equal(after.filter(b => b.archivedAt).length, 1);
  assert.deepEqual(after.find(b => !b.archivedAt).tags.sort(), ["Sky", "Travel"]);
  await click("Restore to shelf · Tide");
  await dialog.getByText("Different books").waitFor();
  await close();
  await close();
  console.log("Duplicate review, dismissal, primary selection, combined tags and restore");

  await click("Edit · Tide");
  await click("Fill metadata");
  assert.equal(requests.length, 0);
  await dialog.getByRole("button", { name: "Search" }).click();
  await dialog.getByText(/New Tide/).first().click();
  await dialog.getByText("North").waitFor();
  assert.equal(requests[0].searchParams.get("q"), "Tide Rin");
  assert.equal(await dialog.getByRole("checkbox").first().isChecked(), false);
  await dialog.getByRole("button", { name: /^Save ·/ }).click();
  await dialog.getByText("Fill metadata").waitFor();
  const tide = (await books()).find(b => b.title === "Tide");
  assert.equal(tide.publication.publisher, "North");
  assert.ok(tide.coverJpeg.startsWith("data:image/jpeg"));
  await click("Fill metadata");
  await click("Undo");
  await dialog.getByText("Fill metadata").waitFor();
  const restored = (await books()).find(b => b.title === "Tide");
  assert.ok(!restored.publication.publisher && !restored.coverJpeg);
  assert.deepEqual(errors, []);
  console.log("Opt-in edition lookup, cover, field selection, metadata history and undo");
} catch (e) {
  console.error(await page.locator("body").innerText(), errors);
  throw e;
} finally { await browser.close(); }
