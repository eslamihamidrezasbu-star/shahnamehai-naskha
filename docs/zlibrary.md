# Z-Library on a private Bookworm server

Bookworm connects to [heartleo/zlib](https://github.com/heartleo/zlib/blob/main/docs/opds.md) on the same machine. One server uses one saved Z-Library session. Anyone with the catalog password can view favorites, history and recommendations and use the account's download quota. Use a private deployment and HTTPS for remote access. Only import books you have permission to download.

1. Install a release of [zlib](https://github.com/heartleo/zlib/releases) that includes the `opds` command. Run `zlib login` in a terminal and follow its prompts.
2. Choose a long, unique catalog password. Set `ZLIB_OPDS_PASSWORD` to the same value in the environments of both processes. Keep it out of source control. In PowerShell 7, run the following in **each** terminal.

   ```powershell
   $env:ZLIB_OPDS_PASSWORD = Read-Host 'Catalog password' -MaskInput
   ```

3. In the first terminal, run `zlib opds`. Leave the defaults in place for the user (`zlib`) and address (`http://127.0.0.1:8080`). Keep this process running.
4. In the second terminal, start Bookworm with `npm run dev` or restart your configured production server. Open **Sources → Z-Library** and enter the catalog password. Keep your Z-Library account credentials in the CLI.
5. Search by title, author or ISBN, or browse the catalog. Select a supported file and click **Add**. Each download uses your quota. Imported books remain in the library when you disconnect.

The browser sends requests to `/api/zlibrary` and keeps catalog credentials in memory for navigation and queued imports. The API only accepts the local catalog's feeds and supported file links. Cover images come from the imported file when available. If the session expires, repeat `zlib login` and restart `zlib opds`.

To disable the source, unset `ZLIB_OPDS_PASSWORD` for Bookworm and restart it. The static GitHub Pages build skips discovery and requires no configuration.

To verify the integration with fixtures, run `npm run build` and then `node tests/zlibrary.mjs` with Chrome installed and port 8080 free.
