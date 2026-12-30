// Run after npm run build, with port 8080 free. No external account needed.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import next from "next";
import { chromium } from "playwright-core";

const password = process.env.ZLIB_OPDS_PASSWORD = "fixture-only";
const authorization = "Basic " + Buffer.from("zlib:" + password).toString("base64");
const origin = "http://127.0.0.1:8080";
const requests = [];
const catalog = createServer((req, res) => {
  requests.push(req.url);
  if (req.headers.authorization !== authorization) return res.writeHead(401).end();
  if (req.url === "/download/123/abcdef.txt")
    return res.writeHead(200, { "Content-Type": "text/plain" }).end("A short story.\n".repeat(100));
  const entry = req.url === "/"
    ? '<title>Favorites</title><link type="application/atom+xml" rel="subsection" href="/favorites"/>'
    : '<title>River</title><author><name>Rin</name></author><link rel="http://opds-spec.org/acquisition" type="text/plain" href="/download/123/abcdef.txt"/>';
  res.writeHead(200, { "Content-Type": "application/atom+xml" });
  res.end('<feed xmlns="http://www.w3.org/2005/Atom"><title>Z-Library</title><entry>' + entry + '</entry></feed>');
});
catalog.listen(8080, "127.0.0.1");
await once(catalog, "listening");
const app = next({ dev: false });
const server = createServer(app.getRequestHandler());
let browser;
try {
  await app.prepare();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  const post = (url, token = authorization) => fetch(base + "/api/zlibrary", {
    method: "POST", headers: { "X-Bookworm-Zlib": token, "X-Bookworm-Feed": url },
  });
  assert.equal((await post(origin, "wrong")).status, 401);
  assert.equal((await post("https://example.org/")).status, 400);
  assert.equal((await post(origin + "/admin")).status, 400);
  assert.equal(requests.length, 0);
  browser = await chromium.launch({ channel: "chrome", args: ["--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ locale: "en-US", serviceWorkers: "block" });
  page.setDefaultTimeout(7000);
  await page.route("**/api/**", route => route.request().url().includes("/api/zlibrary")
    ? route.continue() : route.fulfill({ json: { books: [] } }));
  await page.goto(base);
  const click = name => page.getByRole("button", { name, exact: true }).click();
  await click("Sources");
  await click("Z-Library");
  await page.locator('input[type="password"]').fill(password);
  await click("Connect");
  await page.getByText("Favorites", { exact: true }).waitFor();
  const field = page.getByRole("dialog").getByRole("searchbox");
  await field.fill("River & lake");
  await field.press("Enter");
  await page.getByText("River.txt", { exact: true }).click();
  await click("Add · 1");
  await page.getByText("River", { exact: true }).first().waitFor({ state: "attached" });
  assert.deepEqual(requests, ["/", "/search?q=River+%26+lake", "/download/123/abcdef.txt"]);
  console.log("Z-Library API, remote search and import passed");
} finally {
  await browser?.close();
  server.close();
  catalog.close();
  await app.close();
}
