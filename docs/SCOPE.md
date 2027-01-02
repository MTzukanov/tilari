# Scope

What Tilari does today, what it does not, and what it adds on top of desktop
Kitsas. Feature work follows this file.

Request a missing Kitsas feature or a new Tilari idea in
[GitHub Discussions](https://github.com/MTzukanov/tilari/discussions).

Official [WebKitsas](https://kitsas.fi/docs/) is a limited *cloud* viewer.
Tilari is a **local-first** (then self-hosted) read-write app on the same
`.kitsas` SQLite format.

## Tested on

The author built Tilari for **his own books**: a Finnish limited company with relatively few vouchers (typical for freelancers). Large ledgers, associations, housing companies, sole traders, and other VAT setups have not been a daily test bed. Files should still open; behaviour there is untested.

## What Tilari adds (not in desktop Kitsas)

On start, Tilari can create a new Finnish business-chart book in the browser. Desktop Kitsas remains the reference for what Tilari has not copied yet (other entity types, chart editor, archive). Tilari adds:

- Browser app: one HTML file, a local server, or a self-hosted locker
- Time navigation (Month / financial year / all, prev/next) on reports and ledgers
- Click-through reports: balance sheet → account ledger → voucher, plus an overview with monthly bars (turnover, optional other income and expenses, profit, tax paid)
- **Rental objects** (vuokrakohteet): per cost centre the money invested, cash flow, net yield,
  annual return (IRR), the selling price that returns every euro (after sale costs) and the
  object's documents, computed from the books; links and estimates live in Tilari's own
  `TilariData` table (ADR-023)
- Running **balance** on the account ledger
- In-session **change log**
- Fully working in the browser (OPFS working copy; Chromium can save in place)
- Optional locker: **your Supabase** bucket (encrypted in the tab), or a **Tilari server (local, LAN, or VPS)** (Node HTTP store)
- Use it as a normal web app (each action is a request), or work locally in the tab and save when you choose
- Linux / Windows / macOS packs without a Qt toolchain

## Status

| Area | Status | Notes |
|------|--------|-------|
| Open an existing `.kitsas` | In | File picker, last path, locker |
| Create a **new** empty book | In | On start. Business chart (`yritys`) only: name, Y-tunnus, first fiscal year, VAT, practice. Unsaved OPFS copy until Save. Associations / housing companies still start in desktop Kitsas |
| Expense / income / transfer / other | In | Types 100, 200, 300, 0 |
| Notes voucher (type 800) | In | Header + files, no lines |
| Bank statement (type 400) | Partial | Kitsas-style bank-centric table (white own rows + green other-voucher rows), balance strip, split to own voucher. No bank-file import; Kirjaa dialog later |
| Attachments | Partial | Upload and preview (PDF, JPEG, text). No OCR / parse, no auto-shrink |
| Browse / journal | In | Filters, entries table |
| Balance sheet / P&L / general ledger | In | Period navigation, click-through |
| Overview charts | In | Tilari addition |
| Balance-sheet itemization | Partial | `eraid` grouping is there; not a full Kitsas itemization tool |
| VAT | Partial | Periods and cash-basis codes used in the author’s books; HTML declaration. No OmaVero submit. See [VAT.md](VAT.md) |
| Fiscal statement (tilinpäätös) | In | Dashboard and ten-step closing. See [STATEMENT.md](STATEMENT.md) |
| Chart of accounts | Not yet | Accounts are read from the file and used when booking; no editor |
| Archive | Not yet | Kitsas stores the archive path outside the SQLite file |
| Partners | Partial | Create-on-the-fly when booking; no full partner register |
| Allocations | In | List, P&L, lines; add in settings |
| Rental objects | Partial | Tilari addition. Portfolio, object page, setup from ledger evidence, documents; leases with rent accounts, arrears, exceptions, deposits, VAT leases, water settlements and reminders; housing-company loans entered by hand on the Taloyhtiö tab, their share followed month by month and used in the figures (debt-free prices and sale costs, the rahoitusvastike split; ADR-034), with rate estimates, floors and ceilings in the forecast, and the rahoitusvastike paid read from the vastike invoices that tilari-bank-import lists on the payments (new charges suggested from them). The object-wide forecast comes next; a picker for an object's sale vouchers is not built yet |
| Company documents and deadlines | Partial | Tilari addition (`#/company`). Period and company documents on normal vouchers, suggestions from the book, statutory deadlines. Dividends read from the ledger: decision, payment, withholding and annual report, with their deadlines. Shareholders with dated holdings, each dividend's recipients and withholding, and decision and payment vouchers as drafts, the meeting's minutes kept once on the decision; extraordinary meetings on their own row; the income tax left after the closing and what settled it ([DIVIDENDS.md](DIVIDENDS.md)). No SVOP returns, interim dividends or cancellation yet. ADR-031 |
| Annual tax return (6B) | Partial | Tilari addition, on the company page. Figures for OmaVero and an Ilmoitin file, traced to accounts and reconciled to the cent, with forms 62, 73, 8A and 71B (other assets). Some rarer sections go by hand in OmaVero. Not yet: form 70, 7812, the attachment PDFs' names, and a first check of the file in Ilmoitin. See [TAX_RETURN.md](TAX_RETURN.md) |
| Company settings | Partial | Name, business id, city, VAT period, practice flag. Not a full Kitsas settings dialog |
| Billing | Not yet | Type 210 is read-only |
| Approval workflow | Not yet | Stub only (`#/workflow`, API 501) |
| Payroll | Partial | A payroll voucher (type 500, e.g. Kitsas's palkka.fi import) opens on the lines layout and can be edited, saved as a draft and posted; its pay codes (`palkkakoodi`) are kept. No pay calculation or palkka.fi import of its own, and no new payroll voucher from "Uusi tosite" |
| Budget | Not yet | |
| UI translations | In | `fi` / `sv` / `en` / `de`. First visit asks; choice in `tilari.locale` |

Must keep working where already implemented: VAT periods (`AlvKausi` 1/3/12),
cash-basis VAT (18/118/418, 28/228/428), property allocations, `eraid`, period
lock, mid-month first fiscal year.

## Out until a later ADR

| Module | Why |
|--------|-----|
| **Billing** | Sales invoices / credit notes / reminders, products, apartments-as-invoicing, e-invoices/Maventa |
| **Approval workflow** | Tasks, approval, invoice portal |
| Payroll calculation / import | Payroll vouchers made elsewhere can be posted; computing pay is a different product |
| Budget / standing reference / groups | Empty in the sample book |
| Official Kitsas cloud API | Different product |
| Authelia / Tailscale / production SaaS | ADR-006 |
| Kitupiikki migration wizard | Desktop already did this |

UI shows Billing as “not in this version” (nav → `#/billing`). Approval workflow has no
nav entry; `#/workflow` and `/api/workflow` remain deferred stubs.

## Room to add later

- Empty routers under `/api/billing` and `/api/workflow` return 501
  with `{ "code": "not_in_version", "see": "docs/SCOPE.md" }`.
- Billing nav stub so IA does not need a redesign when billing ships.
  Approval workflow stays API/`#/workflow` only until needed.
- Billing tables (`Tuote`, `Rivi`) are never dropped from the SQLite file.
