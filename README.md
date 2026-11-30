# Papertrader

An offline-capable dashboard for a paper-trade ledger. It runs entirely in the browser and starts with synthetic trades.

## Load data

- In **Settings**, choose **Import spreadsheet** or drop a CSV, XLSX, or Numbers file on the dashboard. The app stores the import and settings in IndexedDB for this browser and device. An XLSX or Numbers workbook can include the account summary, daily marks, and cash ledger along with the trades.
- In **Settings → Remote CSV / GitHub Raw URL**, paste a public raw GitHub file URL or published Google Sheets CSV URL, then select **Refresh data**. The app remembers the URL after a successful import. The source must allow browser CORS requests.
- In **Settings → Map columns**, match renamed headers and supplement the automatic mapping. A missing Ticker or Status mapping opens the same dialog during import. Import notes are visible in Settings.

The public deployment includes synthetic trades. Local imports stay on the device. A published CSV is accessible to anyone who can fetch its URL. A downloaded workbook is the way to keep actual trade data off the public internet.

See [the ledger contract](docs/ledger.md) for exact headers, available extensions, and P&L calculations.

## On iPhone

Open the GitHub Pages site in Safari, then use **Share → Add to Home Screen**. After the first online load, the installed app can reopen offline with the cached sample or the imported ledger. An internet connection is needed for remote refresh. Safari and the Home Screen app may have separate storage. Import in the instance you plan to use.

## Develop and deploy

Use Node.js 22.12 or later. CI uses Node.js 24.

```sh
npm ci
npm test
npm run dev
npm run build
npm run preview
```

GitHub Pages uses **GitHub Actions** as its publishing source. The workflow builds and tests on pushes to `main`, then deploys `dist`. The relative Vite base, manifest scope, and service worker paths support repository subpaths.

## Publish workbook updates from GrokBot

Run `scripts/publish-ledger.sh /path/to/rebuilt-workbook.numbers` after the workbook generator exits successfully. Run one publisher at a time. The publisher commits changed copies to the `ledger` branch and leaves the app's deployment branch alone. Configure a write-enabled GitHub deploy key scoped to this repository on the machine that runs GrokBot. An existing authenticated Git credential helper also works with `PAPERTRADER_GIT_URL=https://github.com/KingKrisp/papertrader.git`.

The [published workbook](https://raw.githubusercontent.com/KingKrisp/papertrader/ledger/data/paper-trades.numbers) and its history are public. Paste that URL into **Settings → Remote CSV / GitHub Raw URL** to load the published workbook. Use **Refresh data** to pull later updates.
