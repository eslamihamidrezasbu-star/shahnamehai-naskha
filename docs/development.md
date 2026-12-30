# Developing Bookworm

[Bookworm](../README.md) · [Architecture](architecture.md) · [Tests](#tests) · [Deployment](#deployment) · [Firestore](#hosting-your-own-sync-service)

## Local setup

Use Node.js 24 and npm, as in the [Pages workflow](../.github/workflows/pages.yml). Run these commands from a fresh checkout.

```sh
npm ci
npm run dev
```

The [postinstall script](../pdf-assets.mjs) copies the PDF.js worker, character maps, fonts, WebAssembly and OCR resources from the installed packages. If you disabled install scripts, run `node pdf-assets.mjs` before starting the app.

Visit [localhost:3000](http://localhost:3000) in a browser with WebGL 2. Choose **Add sample book → Open book**, turn a page and reload. The book should open at the saved spread.

With `DATABASE_URL` unset, the [database module](../src/db/index.ts) creates `.folio-db/` on first use and applies migrations through Drizzle. Setting the variable connects the development server to PostgreSQL instead. Use a separate development database.

The development server runs the **server edition**. To reproduce the public site, build the [static edition](#github-pages) and serve it at its configured base path. Offline installation requires a production build on HTTPS or localhost.

## Tests

Run the same checks as the Pages workflow from the repository root.

```sh
npm test
npm run typecheck
npm run build:pages
```

The unit tests cover page geometry and gestures, annotation conflicts, JSON round trips and translations. For a change to the SQL routes, also run `node --import tsx tests/history-sql.cts`. It uses an isolated PGlite database to check note history, code changes and revocation.

### Browser tests

Install Google Chrome and build the static site with its default `/bookworm` base path. These scripts use Playwright to drive Chrome. Run the checks relevant to your change.

| Command | What it checks |
| --- | --- |
| `node tests/formats.mjs` | All five formats, lighting controls, keyboard access, reduced motion, page turns and saved progress |
| `node tests/library.mjs` | Batch import, scan colors and encrypted archive restore with metadata history across browser profiles |
| `node tests/catalog.mjs` | Smart shelves, duplicate review and restore, Open Library fixtures and metadata undo |
| `node tests/collections.mjs` | Calibre folder changes, OPDS login and credential scope, format selection, cover imports and filtering 1,003 records |
| `node tests/ocr.mjs` | Recognition during reading and library visits, reopening a running job, language changes, search, accented text, cached results and searchable PDFs |
| `node tests/history.mjs` | Local note history and recovery |
| `node tests/sha-mismatch.mjs` | An EPUB metadata edit creates a separate record. Reimporting the original restores its progress and highlight. |
| `npm run test:offline` | Offline startup, updates across tabs, failed installs, release checks with mocked GitHub, backups, local files and sync against a test API. **Also run `npm run build` first.** |

For the large-file checks, set `BOOKWORM_LARGE_DIR` before running `node tests/offline.mjs`. Supply `300.pdf`, `300.epub`, `300.cbz` and the corresponding `500.*` files at exactly 300 and 500 MiB. Use a scanned PDF and illustrated archives, each with at least five pages. Repeat with `BOOKWORM_ENCRYPTED=1` for encrypted device storage or `BOOKWORM_TOUCH=1` for the touch-device warning. These fixtures exercise the import limit. Physical-device checks are tracked in the [roadmap](../ROADMAP.md).

### Firestore emulator

Use the Firebase CLI and a local Firestore emulator with the `demo-bookworm` project. Run these from the repository root so the emulator loads the project's rules.

```sh
firebase emulators:exec --only firestore --project demo-bookworm "node --import tsx tests/cloud.cts"
firebase emulators:exec --only firestore --project demo-bookworm "node tests/offline-cloud.mjs"
firebase emulators:exec --only firestore --project demo-bookworm "node tests/history.mjs"
```

The first command checks concurrent clients, recovery and rejected book uploads. The browser tests cover offline replay, library isolation, file matching and history across devices.

## Deployment

### Updates and releases

Bookworm tracks two versions independently. The package version identifies a release. The Next.js build ID identifies the offline cache for a deployment. Keep the service worker URL stable and serve it with revalidation. Deploy the complete build together, including the generated `sw.js`. The source for both editions is [offline-worker.js](../offline-worker.js).

Set `BOOKWORM_UPDATE_CHECKS=off` **at build time** to remove manual and scheduled GitHub API checks from either edition. The official Pages workflow sets this automatically for the upstream site. Readers can still follow the release history link. This setting does not affect same-origin service worker updates.

For a stable release, update the version with `npm version X.Y.Z --no-git-tag-version`, update the localized summary in `Releases.tsx` and the dictionaries, and add `docs/releases/vX.Y.Z.md`. Commit the changes and push the corresponding tag on the reviewed commit. The [release workflow](../.github/workflows/release.yml) validates the version and notes, checks both builds, runs Chrome offline tests and creates a draft with three static ZIPs for the domain root. The no-checks edition disables GitHub API checks even for a browser with a saved opt-in. All three archives pass through `node tests/release-privacy.mjs archive.zip` (add `--disabled` for no-checks or `--private` for Private) to inspect packaged files, cached URLs and startup requests in Chrome. Review the notes, Firebase settings and archives before publishing the draft as the latest stable release. Tag pushes do not deploy Pages.

For manual deployment from the ZIP, extract into an empty staging directory and publish its contents at the HTTPS domain root. Keep the same browser origin and path when updating. For a subdirectory use the source build below. Never put the static ZIP over a Next.js server installation.

### GitHub Pages

`npm run build:pages` exports the static app to `site/out/`. The [site configuration](../site/next.config.mjs) defaults to `/bookworm`. Set `BOOKWORM_BASE_PATH` to an empty string at build time for a site served at the domain root.

In a fork, choose **Settings → Pages → GitHub Actions**. The [workflow](../.github/workflows/pages.yml) derives the base path from the repository name and checks pull requests targeting `main`. Successful pushes to `main` publish the site. Maintainers can also trigger the workflow manually on `main`.

**Configure your own Firebase project before offering sync on a fork.** Static exports default to local storage. Only the upstream Pages workflow loads the repository’s public web configuration. The Pages workflow publishes the web app only. Firestore rules and indexes require a separate deployment.

### Hosting your own sync service

1. Register a Firebase web app and create a Firestore database. Set `BOOKWORM_FIREBASE_CONFIG` at build time to your public web configuration as a JSON string with `projectId`, `apiKey` and `appId`. Keep service account credentials out of the client and repository.
2. Review the [rules](../firestore.rules) and [index exemptions](../firestore.indexes.json). Test them in the emulator, then deploy them to your project with `firebase deploy --only firestore --project YOUR_PROJECT_ID`.
3. Publish the client after the rules are live. Check that two devices with the same library code and file can share a bookmark. Monitor usage because anyone with access to the app can create a library.

The rules block writes to legacy book and chunk paths while allowing migration of older libraries. They enforce transfer locks, deny access to retired libraries and require access to encrypted history records when editing marks. Keep the rules in place after migration. Old encrypted records can remain in Firestore. See [changing a code](storage.md#change-your-sync-code-and-link) and [removing old copies](storage.md#move-files-from-an-older-installation).

### Next.js server

1. Set `DATABASE_URL` to a PostgreSQL connection string in the server environment. The production server requires it.
2. Back up the database. Apply **only pending** [SQL migrations](../drizzle) in numeric order, currently through [0004](../drizzle/0004_sync_keys.sql).
3. Run `npm run build` and then `npm start`. Serve the site over HTTPS. Treat library codes and links as private credentials.

PostgreSQL holds reading data. A database backup alone cannot restore a reader’s local book files. See [library archives](storage.md#full-library-backup).

## Updating dependencies

After changing dependencies, run `npm run notices` and review the updated [third-party notices](../public/third-party-notices.txt). Both builds include this file. If import limits, shortcuts or deployment steps change, update the corresponding guide and check links from the [README](../README.md) and [roadmap](../ROADMAP.md).
