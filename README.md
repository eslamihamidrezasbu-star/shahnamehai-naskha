<h1 align="center"><img src="public/bookworm-192.png" width="32" alt=""> Bookworm</h1>

<p align="center">
  <strong>A 3D reader for PDF, EPUB, FB2, TXT and CBZ files.</strong><br>
  Drag a page by its corner, write in the margin or hold your place while you look up a reference.
</p>

<p align="center">
  <a href="https://resarytrew.github.io/bookworm/"><img src="docs/images/open.svg" width="154" alt="Open Bookworm in your browser"></a>
  <a href="#choose-your-edition"><img src="docs/images/download.svg" width="154" alt="Compare editions and download Bookworm"></a>
  <a href="#watch-the-bookworm-demo"><img src="docs/images/demo.svg" width="154" alt="Watch the demo"></a>
  <a href="docs/press.md"><img src="docs/images/media.svg" width="154" alt="Press and media"></a>
</p>

<p align="center">
  <a href="https://github.com/resarytrew/bookworm/releases/tag/v1.1.0"><img src="https://img.shields.io/badge/Release-v1.1.0-24493e" alt="Release v1.1.0"></a>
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

<p align="center">
  <strong>Read offline &nbsp; · &nbsp; Keep your files on your device &nbsp; · &nbsp; Sync by choice</strong><br>
  <a href="#privacy-by-default">Privacy</a> &nbsp;·&nbsp; <a href="#quick-start">Quick start</a> &nbsp;·&nbsp; <a href="docs/reading.md">Reading guide</a> &nbsp;·&nbsp; <a href="https://github.com/resarytrew/bookworm/releases/tag/v1.1.0">What’s new in 1.1.0</a>
</p>

## Choose your edition

[Open Bookworm](https://resarytrew.github.io/bookworm/) to start reading immediately, or host a copy on your own HTTPS site. All three downloads include the 3D reader, offline OCR, annotations and encrypted library backups.

| Edition | Best for | OPDS & Open Library | GitHub version checks | Download · v1.1.0 |
| :--- | :--- | :---: | :---: | :--- |
| **Standard** | Browsing catalogs and following releases | Included | Opt-in | [Standard ZIP ↓](https://github.com/resarytrew/bookworm/releases/download/v1.1.0/bookworm-v1.1.0-static-root.zip) |
| **No Checks** | Managing updates yourself while keeping catalogs | Included | Disabled | [No Checks ZIP ↓](https://github.com/resarytrew/bookworm/releases/download/v1.1.0/bookworm-v1.1.0-no-checks-static-root.zip) |
| **Private** | Reading from your own files with local tools | Omitted | Disabled | [Private ZIP ↓](https://github.com/resarytrew/bookworm/releases/download/v1.1.0/bookworm-v1.1.0-private-static-root.zip) |

Extract the ZIP at the root of your HTTPS site. Each ZIP runs without a database or Firebase setup. For a subdirectory or your own sync service, see the [deployment guide](docs/development.md#deployment).

[Release notes](https://github.com/resarytrew/bookworm/releases/tag/v1.1.0) · [All releases](https://github.com/resarytrew/bookworm/releases) · [Source code for v1.1.0](https://github.com/resarytrew/bookworm/tree/v1.1.0)

## Privacy by default

**Your first shelf lives in your browser.** Drop in a book and start reading without an account. You can search a scan, draw in the margin and turn pages offline.

- **Keep the originals.** Bookworm recognizes matching copies on your devices, so you can sync your place and notes while keeping the files on each device.
- **Choose when to connect.** The hosted reader encrypts your progress and annotations on your device before syncing them to Firestore. Pause sync, lock a profile or keep its code in one tab.
- **Take your library with you.** A password-protected `.bookworm` archive carries your books, notes and reading progress to another browser.
- **Choose a quieter setup.** Bookworm Private bundles OCR and reading tools locally and leaves out external catalogs, metadata lookups and GitHub checks.

Open **About Bookworm → Privacy** to manage your data. [Read the privacy guide](PRIVACY.md) · [Security](SECURITY.md)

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

To continue on another device, connect the same library and add the same unmodified file. Renaming it is fine.

| Setup | Where progress and annotations live |
| --- | --- |
| All editions by default | This browser’s IndexedDB |
| Hosted reader with sync enabled | Encrypted records in Firestore |
| Local development with server sync | PGlite in `.folio-db/` |
| Self-hosted Next.js with server sync | PostgreSQL via `DATABASE_URL` |

> [Back up your library](docs/storage.md#full-library-backup) before clearing site data. Clearing it removes local books and pending edits. A `.bookworm` archive includes the originals. Sync and JSON exports cannot recover a lost book file.

[Read offline](docs/storage.md#install-bookworm-and-read-offline) · [Connect devices](docs/storage.md#sync-across-devices) · [Deploy your own instance](docs/development.md#deployment)

## Development

| Command | Result |
| --- | --- |
| `npm test` | Run the reader, annotation and translation tests |
| `npm run typecheck` | Check TypeScript types |
| `npm run build:pages` | Export the static site to `site/out/` |
| `npm run build:private` | Export Private for the domain root |
| `npm run build` | Build the Next.js server edition |

See the [development guide](docs/development.md) for browser tests, database migrations and Firestore rules. The Pages workflow publishes the web app only.

## Documentation and license

- [Reading guide](docs/reading.md) — import from Calibre or OPDS, annotate a scan and learn the shortcuts.
- [Storage and sync](docs/storage.md) — transfer a library, restore a note or change a sync code.
- [Press kit](docs/press.md) — descriptions, screenshots, app icons, video timestamps and coverage.
- [Roadmap](ROADMAP.md) (Russian) · [Report an issue](https://github.com/resarytrew/bookworm/issues) · [Build history](https://github.com/resarytrew/bookworm/actions)

Bookworm’s original code and documentation are available under the [MIT License](LICENSE). © 2026 Resarytrew. [Third-party software and fonts](public/third-party-notices.txt) and the books shown in the demo retain their own terms.
