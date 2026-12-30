// Requires the local v1.0.0 tag. Create a disposable library using the original storage module.
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import assert from "node:assert/strict";
import { chromium, firefox } from "playwright-core";

const path = "src/lib/client/browser.ts";
const previous = execFileSync("git", ["show", "v1.0.0:" + path], {encoding:"utf8"});
const pdf = await readFile("public/demo-en.pdf");
const bundle = async source => (await build({
  stdin: {contents:source,resolveDir:process.cwd()+"/src/lib/client",loader:"ts"},
  bundle:true, write:false, globalName:"library",
})).outputFiles[0].text;
const before = await bundle(previous);
const after = await bundle(await readFile(path,"utf8"));
for (const engine of [chromium, firefox]) {
  const browser = await engine.launch(engine === chromium ? {channel:"chrome"} : {});
  try {
    const page = await browser.newPage();
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.hostname !== "127.0.0.1") return route.abort();
      return url.pathname === "/demo.pdf" ? route.fulfill({body:pdf,contentType:"application/pdf"}) :
        route.fulfill({body:"<title>Upgrade</title>",contentType:"text/html"});
    });
    await page.goto("http://127.0.0.1/");
    await page.addScriptTag({content:before});
    const id = await page.evaluate(async () => {
      const file = await (await fetch("/demo.pdf")).blob();
      const book = await library.uploadBook(file, {title:"Old shelf", author:"Reader", pageCount:7,color:"#ffffff"}, () => {});
      await library.patchBook(book.id, {lastPage:4});
      await library.saveAnnotation(book.id, {id:crypto.randomUUID(),createdAt:new Date().toISOString(),type:"note",page:4,color:"#ff0000",data:{text:"Old note",x:0.3,y:0.2}});
      return book.id;
    });
    await page.reload();
    await page.addScriptTag({content:after});
    assert.deepEqual(await page.evaluate(async id => {
      const {book,annotations} = await library.getBook(id);
      const file = await library.downloadBook(book,()=>{});
      const [a,b] = await Promise.all([file.read(0,file.size),fetch("/demo.pdf").then(r=>r.arrayBuffer())]);
      const original = new Uint8Array(b);
      const bytes = new Uint8Array(a);
      return [book.title,book.lastPage,annotations[0].data.text,bytes.length===original.length && bytes.every((v,i)=>v===original[i])];
    },id),["Old shelf",4,"Old note",true]);
    console.log(engine.name(),"v1.0.0 IndexedDB upgrade preserved PDF bytes, note and page");
  } finally { await browser.close(); }
}
