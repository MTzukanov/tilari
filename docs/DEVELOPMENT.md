# Development

How to run, build and test Tilari from a checkout. Agents: [AGENTS.md](../AGENTS.md) has the
invariants; this file has the commands and the layout.

## Run

Single HTML file (what [tilari.fi/tilari.html](https://tilari.fi/tilari.html) serves):

```bash
cd frontend && npm install && npm run build:singlefile
# open frontend/dist-single/index.html
```

Dev (API `:8000` + Vite `:5173`, HMR for both):

```bash
npm install && npm run install:all
npm run dev
# open http://127.0.0.1:5173  (proxies /api -> :8000)
```

API only: `cd server && ./run.sh`

One process (production UI, no Vite):

```bash
./scripts/run-desktop.sh
# http://127.0.0.1:8000  (prints TILARI_URL=; add --no-browser to skip the tab)
```

Desktop packs (AppImage / Windows / macOS): [PACKAGING.md](PACKAGING.md). Server deploy:
[DEPLOY.md](DEPLOY.md).

### Environment

| Variable | Meaning | Default |
|----------|---------|---------|
| `KITSAS_BOOKS_DIR` / `TILARI_BOOKS_DIR` | Locker storage directory | temp `tilari-books` |
| `TILARI_STATIC` / `KITSAS_STATIC_DIR` | Vite `frontend/dist` (desktop pack) | `frontend/dist` if present |
| `TILARI_PORT` | Unified server listen port | `8000` |
| `TILARI_ALLOWED_ORIGINS`, `TILARI_ALLOWED_HOSTS`, `TILARI_MAX_BODY_MB` | Browser access | see [DEPLOY.md](DEPLOY.md#browser-access) |

### Choosing a book

On start there is no book open. Create a new Finnish business-chart book, pick an existing
`.kitsas`, or open one from a locker. Recents live in `localStorage` (`tilari.recentBooks`).

A Node reload (`tsx watch`, tests) clears the in-memory session; the UI asks again instead of
showing a leftover path.

Close desktop Kitsas before sharing the same file if you need a consistent snapshot (desktop uses
WAL + exclusive lock). Never point the dev server at a production book: use [`testdb/`](../testdb/)
or an invented book.

## Test

```bash
cd server && npm test
cd frontend && npm test && npx tsc -b --noEmit
cd frontend && npm run test:e2e        # Playwright: Chromium, Firefox, WebKit
cd frontend && npm run test:desktop    # production build served by Node
```

Test pyramid, golden books and CI: [TESTING.md](TESTING.md).

Home-page screenshots in `site/img/` come from the invented books `testdb/tilari-demo.kitsas`
(rebuild: `npm run build:testdb:demo`) and `testdb/tilari-properties-loans.kitsas`:
`cd frontend && npm run screenshots:site` ([PAGES.md](PAGES.md)).

## Toolchain

| Tool | Version used when documented |
|------|------------------------------|
| Node.js | **v24.11.1** |
| npm | **11.6.2** |
| OS | Linux |

Frontend: React 19, Vite 8, TypeScript 6, oxlint (resolved versions in
`frontend/package-lock.json`). Server: `sql.js` + Node 24 (`node:sqlite` for the locker
lean-split). Snapshot: [VERSIONS.md](VERSIONS.md).

## Project layout

```
tilari/
|-- README.md                 # what Tilari is
|-- AGENTS.md                 # commands and invariants for agents
|-- MEMORY.md                 # dated decisions and open defects
|-- docs/                     # developer docs (this folder)
|-- site/                     # tilari.fi: home pages + user guides (fi/en/sv/de), static HTML
|-- testdb/                   # golden .kitsas books (invented data, committed)
|-- scripts/run-desktop.sh    # one process: API + production UI
|-- packaging/                # AppImage, Windows zip, macOS .app
|-- server/
|   `-- src/
|       |-- app.ts            # locker + ledger + static + stubs
|       |-- locker/           # opaque store (separate from Ledger)
|       |-- launcher.ts
|       `-- session.ts
`-- frontend/
    |-- vite.config.ts        # /api proxy -> :8000
    |-- e2e/                  # Playwright
    `-- src/
        |-- app/              # shell, navigation
        |-- book/             # Ledger, BookService, persistence, Kitsas rules
        |-- modules/          # reports, vouchers, VAT, properties, company, tax return, ...
        |-- i18n/locales/     # fi (source), sv, en, de
        `-- shared/
```

HTTP API of the Node server: [HTTP_API.md](HTTP_API.md).

## Troubleshooting

| Symptom | Check |
|---------|-------|
| UI loads, API fails | Server running on :8000? Proxy in `vite.config.ts`? |
| Empty / wrong book | Choose `.kitsas` again; use **Open recent** if offered |
| File locked / stale | Close Kitsas desktop; re-upload |
| Finnish text broken | Sources must be UTF-8; avoid Windows-1252 dash bytes (`0x97`) |
| Port 8000 in use | `ss -tlnp` and look for `:8000`, then stop that process |
| Month shows opening balance 0 | Early months may have no prior activity; Month from a full year opens the **end** month |
