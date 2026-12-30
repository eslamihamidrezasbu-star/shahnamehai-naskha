# How Bookworm renders and saves a book

[Bookworm](../README.md) · [Development](development.md) · [Storage and recovery](storage.md)

The reader has two entry points. The [Next.js server app](../src/app) exposes API routes for reading data. The [static app](../site/app) runs in the browser and can connect to Firestore. Both use the same [library](../src/components/Library.tsx), [reader](../src/components/reader/Reader.tsx) and Three.js scene.

## From file to page

Consider two copies of a chapter, one in a PDF and one in an EPUB. The PDF already has page boundaries. The EPUB describes a reading order, so Bookworm has to decide where each page ends before it can turn a sheet or place a bookmark.

```text
PDF ─────────────── PDF.js ──────────────────────┐
EPUB, FB2, TXT ──── text and images ──┐          │
CBZ ─────────────── ordered images ───┴─ layout ─┤
                                                 ▼
                                             PageStore
                                                 │
                                          canvas textures
                                                 ▼
                                             BookScene
```

1. **Read and identify.** [Import](../src/lib/client/importBooks.ts) checks the extension, size and available space. [BookSource](../src/lib/client/bookSource.ts) reads bytes by range and computes a SHA-256 fingerprint in 4 MiB chunks. An [existing match](../src/lib/client/matching.ts) can refresh source details or restore an archived copy without storing the same file twice.
2. **Open the document.** [The loader](../src/lib/client/books.ts) extracts metadata and opens a [PDF.js document](../src/lib/client/pdf.ts) or produces blocks of text, illustrations and page breaks. Bookworm extracts content from EPUB and FB2 files without inserting their markup into the app.
3. **Lay out pages.** [The layout engine](../src/lib/client/flow.ts) measures text after the fonts load. A fixed print area keeps page boundaries stable as the window changes size. CBZ images become individual pages in numeric filename order.
4. **Prepare the spread.** [PageStore](../src/lib/client/pageStore.ts) renders each page to a canvas, composes the paper and annotations, and supplies a Three.js texture. It evicts the least recently used unpinned pages, targeting eight entries on coarse pointers and sixteen elsewhere. Map thumbnails have their own cache.

## Catalogs and book identity

[Folder scans](../src/lib/client/sources.ts) compare relative paths, sizes and modification times. A Calibre scan also checks `metadata.opf` and `cover.jpg`. [OPDS](../src/lib/client/opds.ts) reads Atom and JSON feeds, groups supported download links by entry and fetches the selected format. Both paths feed the same [import queue](../src/components/ImportQueue.tsx).

A file hash identifies the copy that owns reading progress and annotations. A catalog identifier can help recognize a moved entry within its source. [Duplicate review](../src/lib/client/duplicates.ts) also considers ISBN and normalized title and author. Merging adds details to the chosen book and archives the other copy with its original reading data.

[Smart shelves](../src/components/Collections.tsx) save filter rules per browser library. The [matcher](../src/lib/client/classification.ts) evaluates them against current book records. [Open Library lookup](../src/lib/client/catalog.ts) reads publication fields from the selected edition and can fall back to the work for a description. Undo checks the current value of each field before restoring its previous value.

## How the page turns

A sheet has a front and a back. In a 34-page book, the reader starts with 17 sheets on the right. After one turn, pages 2 and 3 face each other. One sheet sits on the left and 16 remain on the right.

[BookScene](../src/lib/three/BookScene.ts) handles the drag, the animated turn and the two stacks. [Page geometry](../src/lib/three/pageShape.ts) determines the position of the gutter, the curve near the spine and the lift at the free edge. The gutter shifts toward the thinner stack as the reader moves through the book.

The [React reader](../src/components/reader/Reader.tsx) coordinates the scene with the [single-page view](../src/components/reader/FocusSheet.tsx), [reading mode](../src/components/reader/ReadingMode.tsx) and [book map](../src/components/reader/BookMap.tsx). For a gesture change, start with the scene and the [reader tests](../tests/reader.test.mjs). For a new tool, check the [tool tray](../src/components/reader/ToolTray.tsx) and [annotation state](../src/components/reader/useAnnotations.ts) together.

## Text, scans and search

PDF.js supplies word positions for PDFs with text. For a scan, [Tesseract.js workers](../src/lib/client/ocr.ts) return words and bounding boxes. Bookworm normalizes the coordinates to page dimensions, so the reader can highlight text on the page image at different zoom levels.

[Background scans](../src/lib/client/backgroundScans.ts) keep the document and workers alive in the current tab when the reader releases its graphics. Reopening the same book checks the file hash before reusing the job. When a detached job finishes, the library keeps only a short notice and releases the document. Offline navigation can replace the page, so Bookworm passes book IDs, file hashes and page ranges through session storage and resumes from the local cache. It never restarts a download automatically.

[Scan results](../src/lib/client/scanCache.ts) stay on the device. Each recognition language has a separate text layer. Switching languages keeps earlier results available. The [PDF exporter](../src/lib/client/searchablePdf.ts) adds a searchable layer to a new document and leaves the library copy untouched.

## Storage and sync

To restore a highlight on a second device, Bookworm needs the same page layout on both. It uses the file fingerprint as the reading record key. Renaming a file preserves the key. Editing even the internal metadata can change it. See the [file matching regression test](../tests/sha-mismatch.mjs).

| Path | Device | Remote service |
| --- | --- | --- |
| Static, local library | [IndexedDB](../src/lib/client/browser.ts) stores files, book details and marks | None |
| Static, linked library | [Encrypted device store](../src/lib/client/offlineBooks.ts) holds files and snapshots | [Firestore](../src/lib/client/vault.ts) stores encrypted reading records |
| Server app with Web Crypto | The same encrypted device store holds files and snapshots | [API routes](../src/app/api) use [Drizzle with PGlite or PostgreSQL](../src/db/index.ts) |

[Storage selection](../src/lib/client/storage.ts) falls back to the browser library without Web Crypto. The [client API](../src/lib/client/api.ts) routes reads and writes. The [sync format](../src/lib/client/reading.ts) includes progress, timestamps, mark coordinates, note text and bookmark labels. Book files, titles, covers and automatically extracted quotes stay local. The SQL service receives reading data in a different format from the encrypted Firestore records.

### What happens after an edit

The [journal](../src/lib/client/journal.ts) records pending changes in IndexedDB by library and book. The [outbox](../src/lib/client/outbox.ts) tracks outstanding edits while the reader remains usable. For a linked library, the journal encrypts pending changes on the device.

[Conflict handling](../src/lib/client/conflicts.ts) preserves both versions of concurrent edits. A stale delete cannot erase a newer revision. A late edit to a deleted note is available as a draft in history. [Recovery instructions](storage.md#note-history-and-conflicts) explain how to restore it.

### Backups and offline use

The [library backup](../src/lib/client/libraryBackup.ts) bundles original files and metadata in a [password-protected archive](../src/lib/client/archiveFile.ts). The [portable JSON format](../src/lib/client/backup.ts) carries one book’s reading data without the file. Neither sync nor a file fingerprint can replace a lost original.

[The offline build](../offline-build.mjs) prepares assets for the [service worker](../offline-worker.js). An offline-ready app can load its interface, PDF tools and OCR models without the network. Imported books live separately in browser storage. See [offline setup](storage.md#install-bookworm-and-read-offline) before testing it.
