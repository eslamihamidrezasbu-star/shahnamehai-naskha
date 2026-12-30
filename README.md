<h1 align="center"><img src="public/bookworm-192.png" width="32" alt=""> Bookworm</h1>

<p align="center">
  <strong>A 3D reader for PDF, EPUB, FB2, TXT and CBZ files.</strong><br>
  Drag a page by its corner, write in the margin or hold your place while you look up a reference.
</p>

<p align="center">
  <a href="https://resarytrew.github.io/bookworm/"><img src="docs/images/open.svg" width="154" alt="Open Bookworm in your browser"></a>
  <a href="#quick-start"><img src="docs/images/start.svg" width="154" alt="Quick start"></a>
  <a href="#watch-the-bookworm-demo"><img src="docs/images/demo.svg" width="154" alt="Watch the demo"></a>
  <a href="docs/press.md"><img src="docs/images/media.svg" width="154" alt="Press and media"></a>
</p>

<p align="center">
  <a href="https://github.com/resarytrew/bookworm/actions/workflows/pages.yml"><img src="https://github.com/resarytrew/bookworm/actions/workflows/pages.yml/badge.svg" alt="Build and deploy Bookworm"></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node.js-24-417e38" alt="Node.js 24"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-eed6ab" alt="MIT license"></a>
</p>

<p align="center">
  <strong>In the press</strong><br>
  <a href="https://www.tomshardware.com/software/applications/open-source-web-app-turns-pdfs-and-epubs-into-3d-books-you-can-leaf-through-in-a-browser-bookworm-supports-annotations-bookmarks-and-encrypted-multi-device-sync">Tom’s&nbsp;Hardware</a>&thinsp;·&thinsp;<a href="https://windowsforum.com/news/bookworm-brings-3d-page-turns-to-pdf-and-epub-reading-with-browser-storage-caveats.458715/?amp=1">Windows&nbsp;Forum</a>&thinsp;·&thinsp;<a href="https://forgepc.co.uk/news/bookworm-open-source-3d-ebook-reader-browser">Forge&nbsp;PC</a>&thinsp;·&thinsp;<a href="https://4pda.to/2026/12/28/464962/onlajn_chitalka_bookworm_prevraschaet_obychnye_elektronnye_knigi_v_tryokhmernye/">4PDA</a><br>
  <a href="https://www.matricedigitale.it/2026/12/28/bookworm-lettore-ebook-pdf-epub-3d-open-source/">Matrice&nbsp;Digitale</a>&thinsp;·&thinsp;<a href="https://techbytes.app/posts/bookworm-is-a-3d-pdf-reader/">Tech&nbsp;Bytes</a>&thinsp;·&thinsp;<a href="https://gadgetsnow.indiatimes.com/tech-news/bookworm-turns-pdfs-and-epubs-into-3d-books-inside-a-web-browser/articleshow/137105420.cms">Gadgets&nbsp;Now</a>&thinsp;·&thinsp;<a href="https://xerj.org/science/bookworm-3d-pdf-reader">XERJ</a>
</p>

<p align="center">
  <a href="https://resarytrew.github.io/bookworm/"><img src="docs/bookworm-preview.gif" width="768" alt="A physics textbook opens on the wooden shelf and its pages bend as the reader turns them"></a>
</p>

## Quick start

Use **Node.js 24**, npm and a browser with **WebGL 2**. The development server creates a local PGlite database on first use. You can leave `DATABASE_URL` unset.

```sh
git clone https://github.com/resarytrew/bookworm.git
cd bookworm
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000), choose **Add sample book** and select **Open book**. Press **→** to turn a page. Press **H**, drag across a sentence and press **M** to find the highlight on the book map.

To try it without installing anything, [open the hosted reader](https://resarytrew.github.io/bookworm/). Drag a DRM-free book onto the shelf or use the sample. The [import limit](docs/reading.md#supported-formats) is 300 MiB per file. Large scans can exhaust memory on mobile devices.

## Bring your library into Bookworm

Open **[Sources](docs/reading.md#sources-and-collections)** to link a Calibre folder or browse a Calibre, Calibre-Web-Automated or OPDS server. Select the books to import. When a catalog offers several formats, choose one before downloading. Linked Calibre folders are read-only. Review changes to book details and covers on the next scan.

For an optional Z-Library source on a private Next.js server, follow the [setup guide](docs/zlibrary.md). GitHub Pages works independently of this service.

| To do this | Open |
| --- | --- |
| Keep a list of unread books added in the last 30 days | **[Collections](docs/reading.md#smart-shelves)**. Choose **Unread**, enter **30**, name the smart shelf and save it. |
| Compare two editions before combining their details | **[Collections → Duplicates](docs/reading.md#review-duplicates)**. Choose the main copy. The other file keeps its reading position and notes in Trash. |
| Find a missing cover, ISBN or publisher | **[Edit → Fill metadata](docs/reading.md#fill-metadata)**. Search Open Library, select an edition and review the proposed changes. |

## Watch the Bookworm demo

https://github.com/user-attachments/assets/a03b2edc-7f04-478e-ae2b-09d0d530532b

Follow a physics textbook from import to the next reading session. The interface and captions are in Russian. Turn on sound to hear the pages and pen. [Watch the MP4](https://resarytrew.github.io/bookworm/bookworm-demo.mp4) · [Scene guide](docs/press.md#video-guide) · [Screenshots](docs/press.md#screenshots)

<p align="center">
  <a href="docs/images/library.png"><img src="docs/images/library-thumb.jpg" width="48%" alt="The Art of Slow Reading on the illuminated shelf"></a>
  <a href="docs/images/notes.png"><img src="docs/images/notes-thumb.jpg" width="48%" alt="A highlighted sentence, a note tab and a red ribbon on an open spread"></a>
</p>

## Architecture

Bookworm uses Next.js and React for the library and reading tools. Three.js renders the shelf, desk and book. Both the static site and the server edition use the same reader.

| Stage | How it works |
| --- | --- |
| [Import](src/lib/client/importBooks.ts) | Read the file in chunks and match its contents against books already on the device. |
| [Organize](docs/architecture.md#catalogs-and-book-identity) | Refresh source details, compare possible duplicates and evaluate saved shelf rules on the device. |
| [Layout](src/lib/client/books.ts) | PDF.js preserves PDF pages. The [layout engine](src/lib/client/flow.ts) paginates EPUB, FB2 and TXT. Each CBZ image becomes a page. |
| [Render](src/lib/client/pageStore.ts) | Compose pages and marks on canvases, then use them as textures on the [turning sheets](src/lib/three/BookScene.ts). |
| [Recognize text](src/lib/client/ocr.ts) | Run Tesseract.js in browser workers. Search a scan, highlight text or [export a searchable PDF](docs/reading.md#export-a-searchable-pdf). |

[Explore the architecture](docs/architecture.md) · [Page geometry](src/lib/three/pageShape.ts) · [Reader controls](src/components/reader/Reader.tsx)

## Storage and deployment

**Book files stay on each device.** Sync matches copies by their SHA-256 fingerprint. To pick up on another device, connect the same library and add the same unmodified file. Renaming it is fine.

| Setup | Where progress and annotations live |
| --- | --- |
| GitHub Pages, default | In this browser’s IndexedDB |
| GitHub Pages with sync | Encrypted records in Firestore |
| Local development | PGlite in `.folio-db/` by default |
| Self-hosted server | PostgreSQL via `DATABASE_URL` |

> [Back up your library](docs/storage.md#full-library-backup) before clearing site data. Clearing it removes local books and pending edits. A `.bookworm` archive includes the originals. Sync and JSON exports cannot recover a lost book file.

[Read offline](docs/storage.md#install-bookworm-and-read-offline) · [Connect devices](docs/storage.md#sync-across-devices) · [Deploy your own instance](docs/development.md#deployment)

## Development

| Command | Result |
| --- | --- |
| `npm test` | Run the reader, annotation and translation tests |
| `npm run typecheck` | Check TypeScript types |
| `npm run build:pages` | Export the static site to `site/out/` |
| `npm run build` | Build the Next.js server edition |

See the [development guide](docs/development.md) for browser tests, database migrations and Firestore rules. The Pages workflow publishes the web app only.

## Documentation and license

- [Reading guide](docs/reading.md) — import from Calibre or OPDS, annotate a scan and learn the shortcuts.
- [Storage and sync](docs/storage.md) — transfer a library, restore a note or change a sync code.
- [Press kit](docs/press.md) — descriptions, screenshots, app icons, video timestamps and coverage.
- [Roadmap](ROADMAP.md) (Russian) · [Report an issue](https://github.com/resarytrew/bookworm/issues) · [Build history](https://github.com/resarytrew/bookworm/actions)

Bookworm’s original code and documentation are available under the [MIT License](LICENSE). © 2026 Resarytrew. [Third-party software and fonts](public/third-party-notices.txt) and the books shown in the demo retain their own terms.
