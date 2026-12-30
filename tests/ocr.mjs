// Run after npm run build:pages. Set BOOKWORM_BROWSER_CHANNEL=chrome for installed Chrome.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { PDFDocument } from "pdf-lib";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import { zipSync } from "fflate";

const browser = await chromium.launch({ channel: process.env.BOOKWORM_BROWSER_CHANNEL, args: ["--enable-unsafe-swiftshader"] });
const base = "http://localhost/bookworm/";
const mime = { js: "text/javascript", mjs: "text/javascript", css: "text/css", html: "text/html",
  txt: "text/x-component", wasm: "application/wasm", woff2: "font/woff2", png: "image/png", webp: "image/webp" };

async function checkExport(page, scans, total) {
  const pending = page.waitForEvent("download");
  await page.getByText("Скачать PDF с текстовым слоем", { exact: true }).click();
  const download = await pending;
  assert.match(download.suggestedFilename(), /OCR\.pdf$/);
  const file = await readFile(await download.path());
  const pdf = await getDocument({ data: new Uint8Array(file),
    standardFontDataUrl: process.cwd() + "/node_modules/pdfjs-dist/standard_fonts/" }).promise;
  try {
    assert.equal(pdf.numPages, total);
    for (let i = 1; i <= total; i++) {
      const sheet = await pdf.getPage(i);
      const { items } = await sheet.getTextContent();
      const text = items.map(item => item.str).join(" ").replace(/\s+/g, " ").trim();
      if (i > scans) {
        assert.equal(text, "Original digital text");
        continue;
      }
      assert.match(text, /библиотека.*public library/i);
      assert.doesNotMatch(text, /ÃÓÊ|Heading/);
      assert.equal(text.match(/library/gi).length, 1);
      const english = items.find(item => /public/i.test(item.str));
      const view = sheet.getViewport({ scale: 1 });
      const [, y] = view.convertToViewportPoint(...english.transform.slice(4));
      assert.ok(y / view.height > 0.15 && y / view.height < 0.29);
      const ops = await sheet.getOperatorList();
      assert.ok(ops.fnArray.includes(OPS.paintImageXObject));
      assert.ok(ops.fnArray.some((op, j) => op === OPS.setTextRenderingMode && ops.argsArray[j][0] === 3));
    }
  } finally {
    await pdf.loadingTask.destroy();
  }
}

async function check(name, buffer, count = 1) {
  console.log("Checking", name);
  const total = name.endsWith(".pdf") ? count + 1 : count;
  const page = await browser.newPage({ reducedMotion: "reduce", deviceScaleFactor: 0.6, viewport: { width: 780, height: 540 }, permissions: ["clipboard-read", "clipboard-write"] });
  page.setDefaultTimeout(90000);
  const errors = [];
  let workers = 0;
  const models = [];
  // Hold worker startup until after a page turn, even on fast machines.
  const gate = Promise.withResolvers();
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*", async route => {
    const url = route.request().url().split("?")[0];
    if (!url.startsWith(base)) return route.abort();
    const path = url.slice(base.length) + (url.endsWith("/") ? "index.html" : "");
    if (path.endsWith(".traineddata.gz")) models.push(path);
    if (path === "ocr/worker.min.js") {
      workers++;
      if (count > 1) await gate.promise;
    }
    const body = await readFile("site/out/" + path).catch(() => null);
    if (!body) return route.fulfill({ status: 404 });
    return route.fulfill({ body, contentType: mime[path.split(".").at(-1)] || "application/octet-stream" });
  });
  await page.addInitScript(() => localStorage.setItem("bookworm.language", "ru"));
  await page.goto(base);
  await page.getByText("Поставить на полку демо-книгу").waitFor();
  await page.locator("input[type=file]").first().setInputFiles({ name, mimeType: "application/octet-stream", buffer });
  await page.getByText("Открыть книгу").click();
  await page.getByLabel("Поиск", { exact: true }).click();
  const search = page.getByPlaceholder("Искать в книге…");
  await search.fill("библиотека");
  await page.getByText("Совпадений нет.").waitFor();
  await page.getByText("Вся книга", { exact: true }).click();
  const recognition = page.getByRole("combobox", { name: "Язык распознавания" });
  if (count > 1) {
    assert.ok(await recognition.isDisabled());
    const badge = page.getByLabel("Поиск", { exact: true }).locator("span");
    await page.getByText("Свернуть и читать").click();
    await badge.waitFor();
    // Switching languages must keep the same recognition job running.
    await page.getByLabel("Свет и настройки").click();
    const language = page.locator("aside select");
    for (const [code, progress] of Object.entries({
      es: "Reconociendo texto · 0 de 3", de: "Texterkennung · 0 von 3",
      it: "Riconoscimento · 0 di 3", fr: "Reconnaissance · 0 sur 3", ru: "Распознавание · 0 из 3",
    })) {
      await language.selectOption(code);
      await page.getByTitle(progress, { exact: true }).waitFor();
    }
    await page.locator("aside").getByLabel("Закрыть", { exact: true }).click();
    await page.getByLabel("Вперёд", { exact: true }).click();
    await page.getByText("2–3", { exact: true }).waitFor();
    await page.getByLabel("Поиск", { exact: true }).click();
    await page.getByText("Остановить", { exact: true }).waitFor();
    await page.locator("aside").getByLabel("Закрыть", { exact: true }).click();
    const shelf = page.getByRole("region", { name: "Распознавание в фоне" });
    const back = page.getByLabel("В библиотеку", { exact: true });
    const reopen = page.getByRole("button", { name: /Продолжить чтение|Открыть книгу/ });
    await back.click();
    await shelf.getByRole("progressbar").waitFor();
    const pool = workers;
    assert.ok(pool > 0);
    await reopen.click();
    await badge.waitFor();
    await page.getByText("2–3", { exact: true }).waitFor();
    await back.click();
    await shelf.getByRole("progressbar").waitFor();
    // All recognition runs while the book is closed.
    gate.resolve();
    await shelf.getByText("Готово · Страниц с текстом: 3").waitFor();
    assert.equal(workers, pool);
    await reopen.click();
    await page.getByText("2–3", { exact: true }).waitFor();
    await page.getByLabel("Назад", { exact: true }).click();
    await page.waitForFunction(() => document.querySelector('input[type=range][max="3"]')?.value === "1");
    await page.getByLabel("Поиск", { exact: true }).click();
    await search.fill("библиотека");
  } else {
    await page.getByText("Страниц с текстом:", { exact: false }).waitFor();
  }
  await page.getByText(`Сохранено на устройстве: ${count} стр.`).waitFor();
  const matches = page.locator("aside mark").filter({ hasText: /библиотека/i });
  await matches.first().waitFor();
  assert.equal(await matches.count(), count);
  assert.ok(workers > 0);
  const started = workers;
  // Reopening must restore search and selection without loading Tesseract.
  await page.reload();
  await page.getByLabel("Поиск", { exact: true }).click();
  await page.getByText(`Сохранено на устройстве: ${count} стр.`).waitFor();
  await search.fill("library");
  const restored = page.locator("aside mark").filter({ hasText: /library/i });
  await restored.first().waitFor();
  assert.equal(await restored.count(), count);
  await page.getByText("Вся книга", { exact: true }).click();
  await page.getByText(`Страниц с текстом: ${total} из ${total}`).waitFor();
  await checkExport(page, count, total);
  assert.equal(workers, started);
  await page.getByText("Текст скана · стр. 1").click();
  const copy = page.getByText("Копировать", { exact: true });
  await copy.click();
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
  assert.match(await clipboard(), /библиотека.*library/is);
  const start = await page.locator("dialog tspan").filter({ hasText: /public/i }).first().boundingBox();
  const word = await page.locator("dialog tspan").filter({ hasText: /library/i }).first().boundingBox();
  await page.mouse.move(start.x + 1, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(word.x + word.width - 1, word.y + word.height / 2, { steps: 8 });
  await page.mouse.up();
  await copy.click();
  assert.match(await clipboard(), /^public library$/i);
  if (name.endsWith(".pdf")) {
    await page.getByRole("dialog").getByText("Закрыть").click();
    assert.equal(await recognition.inputValue(), "rus+eng");
    for (const [code, term] of Object.entries({
      rus: "библиотека", eng: "library", spa: "español", deu: "Straße", ita: "città", fra: "bibliothèque",
    })) {
      console.log("Recognizing", code, term);
      const before = models.length;
      await recognition.selectOption(code);
      await page.getByText("Сохранено на устройстве: 0 стр.").waitFor();
      await page.getByText("Совпадений нет.").waitFor();
      await search.fill(term);
      await page.getByText("Стр. 1", { exact: true }).click();
      await page.getByText("Страниц с текстом: 1 из 1").waitFor();
      assert.deepEqual(models.slice(before), [`ocr/${code}.traineddata.gz`]);
      await page.locator("aside mark").filter({ hasText: term }).waitFor();
      await page.getByText("Текст скана · стр. 1").click();
      await copy.click();
      assert.ok((await clipboard()).toLowerCase().includes(term.toLowerCase()));
      await page.getByRole("dialog").getByText("Закрыть").click();
    }
    const done = workers;
    await page.reload();
    await page.getByLabel("Поиск", { exact: true }).click();
    assert.equal(await recognition.inputValue(), "fra");
    await search.fill("bibliothèque");
    await page.locator("aside mark").filter({ hasText: "bibliothèque" }).waitFor();
    const pending = page.waitForEvent("download");
    await page.getByText("Скачать PDF с текстовым слоем", { exact: true }).click();
    const bytes = await readFile(await (await pending).path());
    const pdf = await getDocument({ data: new Uint8Array(bytes) }).promise;
    try {
      const { items } = await (await pdf.getPage(1)).getTextContent();
      assert.match(items.map(item => item.str).join(" "), /bibliothèque/i);
    } finally { await pdf.loadingTask.destroy(); }
    await recognition.selectOption("spa");
    await search.fill("español");
    await page.locator("aside mark").filter({ hasText: "español" }).waitFor();
    await recognition.selectOption("rus+eng");
    await search.fill("библиотека");
    await matches.first().waitFor();
    assert.equal(workers, done);
  }
  assert.deepEqual(errors, []);
  await page.close();
}

try {
  const source = await browser.newPage();
  const image = await source.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 1200;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 900, 1200);
    ctx.fillStyle = "black";
    ctx.font = "48px Arial";
    ctx.fillText("Городская библиотека", 90, 160);
    ctx.fillText("The public library", 90, 250);
    ctx.fillText("Un libro en español", 90, 350);
    ctx.fillText("Die Straße in Berlin", 90, 450);
    ctx.fillText("La città di Roma", 90, 550);
    ctx.fillText("La bibliothèque de Paris", 90, 650);
    return canvas.toDataURL();
  });
  await source.setContent(`<body style="margin:0"><img width="900" src="${image}"></body>`);
  const pdf = await source.pdf({ width: "900px", height: "1200px" });
  await source.close();
  const png = Buffer.from(image.split(",")[1], "base64");
  await check("Scan.cbz", Buffer.from(zipSync({ "1.png": png, "2.png": png, "3.png": png })), 3);
  const mixed = await PDFDocument.load(pdf);
  mixed.getPage(0).drawText("Heading ÃÓÊÀÊÈÇÞÄÖÉÛ", { opacity: 0, x: 40, y: 500 });
  mixed.addPage().drawText("Original digital text", { x: 40, y: 500 });
  await check("Scan.pdf", Buffer.from(await mixed.save()));
} finally {
  await browser.close();
}
