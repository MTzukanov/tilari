# HTTP API

The optional Node server (`server/`) answers these routes. The browser engine does not need them:
without a server, the same `Ledger` runs in the tab (ADR-016). Locker routes (`/api/books*`) are
opaque storage and never parse vouchers; ledger routes serve the **On the server** engine.

Base: `http://127.0.0.1:8000` (or via the Vite proxy `/api/...`). Browser access rules
(origins, hosts, body size): [DEPLOY.md](DEPLOY.md#browser-access).

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/health` | `{ ok, locker, opened, ... }` |
| GET | `/api/books` | List stored books (lean size + attachment hashes) |
| GET/PUT | `/api/books/{id}` | Lean `.kitsas` (`ETag` = ledger sha256) |
| GET/PUT | `/api/books/{id}/attachments` | TILARIAT attachment pack (`ETag` = attachments sha256) |
| GET | `/api/books/{id}/attachments/{sha}` | Single attachment blob |
| GET | `/api/meta` | Company, periods, `kp_versio`, `source_name` (409 if no book) |
| POST | `/api/open` | multipart field `file` (`.kitsas`) -> meta |
| POST | `/api/open-path` | `{ path }` on disk -> meta |
| POST | `/api/open-locker/{id}` | open locker book on server -> meta (http engine) |
| GET | `/api/accounts` | Chart: number, type, name, IBAN |
| GET | `/api/balances?date=YYYY-MM-DD` | All balances + `lines[]` with `section` |
| GET | `/api/entries?account=&start_date=&end_date=` | Ledger + opening, per-row running balance, closing |
| GET | `/api/vouchers/{id}` | Full voucher: header, all lines, attachment metadata |
| GET | `/api/attachments/{id}` | Attachment bytes (`Content-Disposition: inline`) |
| GET | `/api/allocations` | Cost centres / projects (`Kohdennus`) |
| GET | `/api/allocations-summary?start_date=&end_date=&include_projects=` | Per cost-centre P&L totals for a period |
| GET | `/api/allocations/{id}` | One allocation metadata |
| GET | `/api/allocations/{id}/balances?start_date=&end_date=&include_projects=` | P&L by account + income/expense/profit |
| GET | `/api/allocations/{id}/entries?start_date=&end_date=&include_projects=&pnl_only=` | Lines for one cost centre |

Money fields end in `_snt` and are integer cents.

## Balance-sheet line `section`

| Value | Meaning |
|-------|---------|
| `vastaavaa` | Assets (account number string starts with `1`) |
| `vastattavaa` | Liabilities / equity (`2...`, including `BE` / `T`) |
| `tulos` | P&L (`>= '3'` as text) |

Balances are **computed** from journal lines (`Vienti`, cents), not stored. Posted only:
`Tosite.tila >= 100` (voucher status).

## Ledger running balance

- **Opening balance**: activity strictly before the period start (P&L limited to current fiscal year start)
- **Per row**: assets (`tyyppi` starts with `A`, or number `1...`): +debit −credit; else +credit −debit
- **Closing balance**: same as the main report `/saldot` for that account as of the period end
  (includes special `BE` / `T` when applicable)

Upstream references for these rules: [DATA_MODEL.md](DATA_MODEL.md#upstream-references).
