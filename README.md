# Tilari

**Bookkeeping in the browser for small Finnish companies. Your books stay in your own file.**

![Test](https://github.com/MTzukanov/tilari/actions/workflows/test.yml/badge.svg?branch=main)

[**Open Tilari**](https://tilari.fi/tilari.html) · [Try a sample company](https://tilari.fi/tilari.html?demo) · [Home page](https://tilari.fi) ·
[User guide](https://tilari.fi/en/docs/) · [Discussions](https://github.com/MTzukanov/tilari/discussions)

![Tilari's overview: turnover, profit and the income tax estimate by month](site/img/summary-en.jpg)

## What it is

Tilari is a double-entry bookkeeping app for small Finnish limited companies: vouchers, reports,
VAT, the year-end closing, the company's yearly cycle and the annual tax return. It runs entirely in the browser: one HTML
file, no install and no account. The book is a file on your computer or in a storage locker you
control, never in a Tilari cloud.

Tilari opens and saves the `.kitsas` files of desktop
[Kitsas](https://github.com/artoh/kitupiikki), the open-source Finnish bookkeeping program. In
this version the same file can go back and forth between the two
([COMPATIBILITY.md](docs/COMPATIBILITY.md)). Tilari is **not** a Kitsas Oy product and is not
supported by Kitsas Oy.

## Why it exists

I built Tilari for my own company's books. Desktop Kitsas does the bookkeeping well, but I wanted
it in a browser, on any device, with the book still in a file I own. And I wanted the work around
the books done inside them instead of in spreadsheets and calendars: the company's yearly cycle
(statements, minutes, dividends, filings and their deadlines) and a tax return that reconciles
to the cent.

It is also my portfolio project: a real product used on real books, with the engineering written
down (decisions, tests, CI) so others can read how it was built.

## Features

- **Posting** - expenses, income, transfers and bank statements with attachments.
- **Reports and charts** - a monthly overview, balance sheet, P&L, general ledger and journal;
  click from a figure to the account and the voucher.
- **The company's yearly cycle** - financial statements, board and AGM minutes, dividends and
  filings per financial year, with their statutory deadlines and what is still missing.
- **Annual tax return (6B)** - figures for OmaVero and an Ilmoitin file straight from the books,
  each traced to accounts and reconciled to the cent.
- **VAT and year-end closing** - VAT return per period, a filed period is locked; a step-by-step
  closing.
- **Your data stays yours** - a local file, an encrypted locker in your own Supabase, or your own
  Tilari server.
- **Also: rental properties** - leases, deposits, water settlements, housing-company loan shares,
  cash flow and return per object, all computed from the ledger.
- **Four languages** - Finnish, Swedish, English and German.

What is in and what is not yet (invoicing, payroll, the archive, a chart-of-accounts editor):
[docs/SCOPE.md](docs/SCOPE.md).

## Architecture

```mermaid
flowchart LR
  UI[React UI] --> BS{{BookService}}
  BS -->|default| W[WasmBookService<br/>Ledger on SQLite wasm, in the tab]
  BS -->|optional| H[HttpBookService] --> N[Node server<br/>the same Ledger]
  W --> F[(.kitsas file<br/>OPFS working copy)]
  W --> L[(Locker: own Supabase, AES-GCM in the tab,<br/>or a Tilari server)]
```

- One TypeScript `Ledger` holds every posting and report rule. It runs on SQLite compiled to
  WebAssembly in the browser, or in Node when the user picks server processing.
- The book is the Kitsas SQLite file itself (schema 24), so Kitsas can open what Tilari saves.
  Tilari's own data (rental objects, company documents) lives in one extra table.
- Storage is pluggable: a file, the browser's private file system (OPFS), or a locker that only
  stores bytes. The Supabase locker encrypts in the tab, so the storage never sees the book.

Decisions and their reasons: [docs/DECISIONS.md](docs/DECISIONS.md) (36 ADRs). Modes in detail:
[docs/WORKING_MODES.md](docs/WORKING_MODES.md).

## Tech stack

| Area | Tools |
|------|-------|
| Frontend | TypeScript 6, React 19, Vite 8, a small JSON i18n engine |
| Data | SQLite via sql.js (WebAssembly) in the browser; Node 24 `node:sqlite` on the server |
| Browser APIs | OPFS, File System Access API (save in place), Web Crypto (AES-GCM) |
| Server | Node 24 stdlib `http`, no framework |
| Tests | Vitest (about 120 test files), Playwright on Chromium, Firefox and WebKit, golden `.kitsas` books |
| Delivery | GitHub Actions: tests, single-file build to GitHub Pages, a preview build per PR; AppImage, Windows and macOS packs |

## Engineering notes

- **Money is integer cents** everywhere: database, JSON and API (`*_snt`).
- **Kitsas rules are ported, not invented**: voucher numbering, VAT locks, closed periods and the
  audit log follow the upstream C++ code, cited file by file in [AGENTS.md](AGENTS.md).
- **Golden test books** in [`testdb/`](testdb/) hold invented data with known figures; tests
  assert to the cent. No real book is ever used in tests.
- **Figures are computed, not stored**: Tilari saves links and inputs, never derived numbers, so
  a change in the ledger shows up everywhere at once.

## Quick start

Use it: open [tilari.fi/tilari.html](https://tilari.fi/tilari.html) and create a new book, or
[try a sample company](https://tilari.fi/tilari.html?demo): an invented consulting firm with two
closed financial years, built in your browser. The same book is a download at
[tilari.fi/tilari-demo.kitsas](https://tilari.fi/tilari-demo.kitsas).

Develop:

```bash
npm install && npm run install:all
npm run dev          # API :8000 + Vite :5173
```

Build, test, environment and layout: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Status

Tilari is built and tested on the books of a small Finnish limited company with a modest number
of vouchers. Other entity types (associations, housing companies, sole traders) and other VAT
setups open but are not tested. There is no published schedule; ask for features in
[Discussions](https://github.com/MTzukanov/tilari/discussions).

## Docs

| For | Where |
|-----|-------|
| Users | [User guide](https://tilari.fi/en/docs/) on tilari.fi (fi / en / sv / de), source in [`site/`](site/) |
| Developers | [DEVELOPMENT](docs/DEVELOPMENT.md) · [DECISIONS](docs/DECISIONS.md) · [SCOPE](docs/SCOPE.md) · [DATA_MODEL](docs/DATA_MODEL.md) · [HTTP_API](docs/HTTP_API.md) · [TESTING](docs/TESTING.md) · [WORKING_MODES](docs/WORKING_MODES.md) · [STORAGE](docs/STORAGE.md) |
| Domain | [VAT](docs/VAT.md) · [STATEMENT](docs/STATEMENT.md) · [TAX_RETURN](docs/TAX_RETURN.md) · [DIVIDENDS](docs/DIVIDENDS.md) · [VOCABULARY](docs/VOCABULARY.md) |
| Running it | [PACKAGING](docs/PACKAGING.md) · [DEPLOY](docs/DEPLOY.md) · [PAGES](docs/PAGES.md) |
| Agents | [AGENTS.md](AGENTS.md) |

## License

Tilari is **GPL-3.0-or-later** with the extra conditions in [LICENSE](LICENSE), matching upstream
Kitsas. Schema and posting rules are ported from that open-source code. Bundled libraries keep
their own notices: [THIRD_PARTY.md](THIRD_PARTY.md).

Built by [Michael Tzukanov](https://github.com/MTzukanov).
