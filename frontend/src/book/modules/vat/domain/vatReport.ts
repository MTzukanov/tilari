/**
 * What the VAT return's `alv.pdf` says, gathered from the book right after the return is booked:
 * the boxes, where the figures come from (one row per transaction), the return's own entry, what
 * to book when the tax is paid, and (cash basis) the VAT that moves to later periods.
 * The layout is `vatPdf.ts`; this module only reads the book and groups lines.
 */
import { getSettings } from '../../../access'
import { isPracticeValue } from '../../../clock'
import type { SqliteDb } from '../../../sqlite'
import type { VatDetailLine, VatSummary } from './vat'
import { parkedPayableAccount, parkedReceivableAccount, vatPayableAccount, vatReceivableAccount } from './vatCashBasis'

export type VatReportRow = {
  date: string
  voucher: string
  /** First line: partner, or what the line is when there is none. */
  who: string
  /** Second line (small): account name and a real message. */
  what: string
  net_cents: number
  tax_cents: number
  /** null where the table has no total column (reverse charge, sales without VAT). */
  gross_cents: number | null
}

export type VatGroupKind = 'sales' | 'purchase' | 'reverse' | 'untaxed' | 'other'

export type VatReportGroup = {
  /** sales:2550, purchase, eu_services, eu_goods, non_eu_services, construction_purchases, imports,
   *  zero_sales, eu_goods_sales, eu_service_sales, construction_sales, other */
  key: string
  /** 2A, 2B ... in the order printed. */
  letter: string
  kind: VatGroupKind
  title: string
  subtitle: string
  /** Rate in percent when the group has one (sales by rate, one-rate reverse charge). */
  rate: number | null
  rows: VatReportRow[]
  net_cents: number
  tax_cents: number
  gross_cents: number | null
  /** Deductible tax in the group (purchases: the tax; reverse charge: its 2xx lines). */
  deduction_cents: number
}

export type VatPostingRole = 'tax' | 'deduction' | 'payable' | 'refund' | 'other'

export type VatPostingLine = {
  account: number
  name: string
  debit_cents: number
  credit_cents: number
  role: VatPostingRole
  description: string
}

export type VatOpenItem = { voucher: string; partner: string; date: string; tax_cents: number }

export type VatReport = {
  company: string
  business_id: string
  practice: boolean
  start_date: string
  end_date: string
  due_date: string
  cash_basis: boolean
  /** Day the report was made. */
  made: string
  voucher: string
  voucher_date: string
  boxes: Record<string, number>
  payable_cents: number
  groups: VatReportGroup[]
  posting: VatPostingLine[]
  /** VAT liability / receivable accounts that are not zero at the period end after the entry. */
  leftovers: { account: number; name: string; cents: number }[]
  /** The line the net tax is settled on (null when tax and deductions cancel out). */
  settlement: { account: number; name: string; cents: number } | null
  /** Asetus VeroOmaViite (reference for self-assessed taxes), '' when not set. */
  tax_reference: string
  /** Cash basis only: unpaid invoices whose VAT moves to a later period. */
  open_sales: VatOpenItem[] | null
  open_purchases: VatOpenItem[] | null
}

type GroupDef = { key: string; kind: VatGroupKind; title: string; order: number }

const REVERSE_SUBTITLE = 'Vero ilmoitetaan ja vähennetään samalla kaudella – vaikutus maksettavaan 0 €.'

const GROUPS: Record<number, GroupDef> = {
  21: { key: 'purchase', kind: 'purchase', title: 'Ostot, joiden vero vähennetään', order: 10 },
  22: { key: 'purchase', kind: 'purchase', title: 'Ostot, joiden vero vähennetään', order: 10 },
  23: { key: 'purchase', kind: 'purchase', title: 'Ostot, joiden vero vähennetään', order: 10 },
  28: { key: 'purchase', kind: 'purchase', title: 'Ostot, joiden vero vähennetään', order: 10 },
  25: { key: 'eu_services', kind: 'reverse', title: 'EU-palveluostot (käännetty verovelvollisuus)', order: 20 },
  24: { key: 'eu_goods', kind: 'reverse', title: 'EU-tavaraostot (käännetty verovelvollisuus)', order: 21 },
  29: { key: 'non_eu_services', kind: 'reverse', title: 'Palveluostot EU:n ulkopuolelta (käännetty verovelvollisuus)', order: 22 },
  26: { key: 'construction_purchases', kind: 'reverse', title: 'Rakentamispalvelu- ja metalliromuostot (käännetty verovelvollisuus)', order: 23 },
  27: { key: 'imports', kind: 'reverse', title: 'Tavaroiden maahantuonti EU:n ulkopuolelta', order: 24 },
  19: { key: 'zero_sales', kind: 'untaxed', title: 'Myynnit verokannalla 0 %', order: 30 },
  14: { key: 'eu_goods_sales', kind: 'untaxed', title: 'Tavaramyynnit muihin EU-maihin', order: 31 },
  15: { key: 'eu_service_sales', kind: 'untaxed', title: 'Palvelumyynnit muihin EU-maihin', order: 32 },
  16: { key: 'construction_sales', kind: 'untaxed', title: 'Rakentamispalvelu- ja metalliromumyynnit (ostaja maksaa veron)', order: 33 },
}

const TAXED_SALES = new Set([11, 12, 13, 18, 51])
const OTHER: GroupDef = { key: 'other', kind: 'other', title: 'Muut ALV-kirjaukset', order: 90 }

export function formatRate(pct: number): string {
  return String(Math.round(pct * 100) / 100).replace('.', ',')
}

function groupDef(base: number, pct: number): GroupDef {
  if (TAXED_SALES.has(base)) {
    return { key: `sales:${Math.round(pct * 100)}`, kind: 'sales', title: `Myynnit, ${formatRate(pct)} %`, order: -pct }
  }
  return GROUPS[base] ?? OTHER
}

/** A payment reference: RF creditor reference or a Finnish reference number, spaces allowed. */
const REF = String.raw`(?:RF\d{2}[\d\s]*|[\d\s]+)`

const BOILERPLATE = [
  new RegExp(`^IBAN-maksu viitteellä\\s+${REF}$`, 'i'),
  new RegExp(`^Maksu vastaanottajalle\\b.*\\bviitteellä\\s+${REF}$`, 'i'),
  /^Korttimaksu saajalle\b.*$/i,
  new RegExp(`^viitteellä\\s+${REF}$`, 'i'),
  new RegExp(`^${REF}$`, 'i'),
]

/** The entry's text when it is a real message; bank boilerplate and bare references give ''. */
export function cleanMessage(text: string, partner = ''): string {
  let s = text.replace(/\s+/g, ' ').trim()
  s = s.replace(/^Maksuperusteinen ALV maksu\s*/i, '')
  s = s.replace(/^IBAN-maksu viestillä:?\s*/i, '')
  if (!s || BOILERPLATE.some((re) => re.test(s))) return ''
  if (partner && s.toLowerCase() === partner.trim().toLowerCase()) return ''
  return s
}

/** Kitsas-style voucher number: "12", or "ALV 12" with a series. */
export function voucherLabel(docNumber: number | null, series: string, id: number): string {
  const num = docNumber ? String(docNumber) : String(id)
  return series.trim() ? `${series.trim()} ${num}` : num
}

type Slot = 'net' | 'tax' | 'ded'

type Building = {
  def: GroupDef
  pct: number
  base: number
  first: VatDetailLine
  net_cents: number
  tax_cents: number
  ded_cents: number
  hasNet: boolean
  hasTax: boolean
  hasDed: boolean
  taxCode: number
  messages: string[]
}

function slotOf(code: number): Slot {
  if (code >= 100 && code < 200) return 'tax'
  if (code >= 200 && code < 300) return 'ded'
  return 'net'
}

/**
 * One row per transaction: a net line and the VAT line(s) booked with it on the same voucher
 * (same base code and rate, paired in line order) become one row. VAT lines without a net line
 * (cash-basis tax realized on payment, corrections) get their net from the tax and the rate.
 * Settlement (901) and parked cash-basis lines (4xx) are not rows; nor are cash-basis net lines
 * (18/28), whose tax is reported when paid.
 */
export function groupVatLines(detail: VatDetailLine[], labels: (line: VatDetailLine) => string): VatReportGroup[] {
  const byKey = new Map<string, Building[]>()
  const order: Building[] = []
  for (const line of detail) {
    const code = line.vat_code
    if (code === 901 || (code >= 400 && code < 500)) continue
    if (code === 18 || code === 28) continue
    const base = code % 100
    const pct = Number(line.vat_percent || 0)
    const def = groupDef(base, pct)
    const slot = slotOf(code)
    const sales = def.kind === 'sales' || def.kind === 'untaxed' || def.kind === 'other'
    const signed = (l: VatDetailLine, debitPositive: boolean) =>
      debitPositive ? l.debit_cents - l.credit_cents : l.credit_cents - l.debit_cents
    const key = `${line.voucher_id}|${def.key}|${base}|${pct}`
    const list = byKey.get(key) ?? []
    byKey.set(key, list)
    // A VAT line joins the first row of its kind still missing one; a net line joins a row that
    // so far has only VAT (VAT line first), else starts a row.
    const row0 =
      slot === 'tax'
        ? list.find((r) => !r.hasTax)
        : slot === 'ded'
          ? list.find((r) => !r.hasDed)
          : list.find((r) => !r.hasNet && (r.hasTax || r.hasDed))
    let row: Building | undefined = row0
    if (!row) {
      row = {
        def,
        pct,
        base,
        first: line,
        net_cents: 0,
        tax_cents: 0,
        ded_cents: 0,
        hasNet: false,
        hasTax: false,
        hasDed: false,
        taxCode: 0,
        messages: [],
      }
      list.push(row)
      order.push(row)
    }
    if (slot === 'net') {
      row.hasNet = true
      row.net_cents += signed(line, !sales)
      row.first = line
    } else if (slot === 'tax') {
      row.hasTax = true
      row.taxCode = code
      // Sales tax and reverse-charge tax are credits; a purchase group has no 1xx lines.
      row.tax_cents += signed(line, false)
    } else {
      row.hasDed = true
      if (!row.taxCode) row.taxCode = code
      row.ded_cents += signed(line, true)
    }
    const msg = cleanMessage(line.description, line.partner_name)
    if (msg && !row.messages.includes(msg)) row.messages.push(msg)
  }

  const groups = new Map<string, VatReportGroup & { order: number; rates: Set<number> }>()
  for (const r of order) {
    const def = r.def
    let group = groups.get(def.key)
    if (!group) {
      group = {
        key: def.key,
        letter: '',
        kind: def.kind,
        title: def.title,
        subtitle: def.kind === 'reverse' ? REVERSE_SUBTITLE : '',
        rate: def.kind === 'sales' ? r.pct : null,
        rows: [],
        net_cents: 0,
        tax_cents: 0,
        gross_cents: def.kind === 'reverse' || def.kind === 'untaxed' ? null : 0,
        deduction_cents: 0,
        order: def.order,
        rates: new Set(),
      }
      groups.set(def.key, group)
    }
    if (r.pct) group.rates.add(r.pct)
    // Purchases: the deductible 2xx is the row's tax. Reverse charge: tax is the 1xx, its 2xx the deduction.
    const tax =
      def.kind === 'purchase' ? r.ded_cents : def.kind === 'other' ? r.tax_cents - r.ded_cents : r.tax_cents
    const deduction = def.kind === 'purchase' || def.kind === 'reverse' ? r.ded_cents : 0
    const taxBase = def.kind === 'reverse' ? r.tax_cents || r.ded_cents : tax
    const net = r.hasNet ? r.net_cents : r.pct ? Math.round((taxBase * 100) / r.pct) : 0
    const paid =
      !r.hasNet && (r.taxCode === 118 || r.taxCode === 228)
        ? r.taxCode === 118
          ? 'maksettu myyntilasku'
          : 'maksettu ostolasku'
        : ''
    const partner = r.first.partner_name.trim()
    // A message inside a longer one (the voucher title copied to its VAT line) is not repeated.
    const msg = r.messages.filter((m, i, all) => !all.some((o, j) => j !== i && o.includes(m) && o !== m)).join(' · ')
    const accountName = paid ? paid : r.first.account_name
    const who = partner || msg || accountName || String(r.first.account)
    const what = [accountName, partner ? msg : '']
      .filter((part, i, all) => part && part !== who && all.indexOf(part) === i)
      .join(' · ')
    const gross = group.gross_cents == null ? null : net + tax
    group.rows.push({
      date: r.first.date,
      voucher: labels(r.first),
      who,
      what,
      net_cents: net,
      tax_cents: tax,
      gross_cents: gross,
    })
    group.net_cents += net
    group.tax_cents += tax
    if (group.gross_cents != null && gross != null) group.gross_cents += gross
    group.deduction_cents += deduction
  }
  const sorted = [...groups.values()].sort((a, b) => a.order - b.order)
  return sorted.map((g, i) => {
    const { order: _order, rates, ...rest } = g
    void _order
    const rate = rest.kind === 'reverse' && rates.size === 1 ? [...rates][0] : rest.rate
    return { ...rest, rate, letter: `2${String.fromCharCode(65 + i)}` }
  })
}

function accountNames(db: SqliteDb, accounts: number[]): Map<number, string> {
  const out = new Map<number, string>()
  if (!accounts.length) return out
  const list = [...new Set(accounts)].filter(Number.isSafeInteger)
  for (const row of db.all<{ numero: number; name: string | null }>(
    `SELECT numero, json_extract(json, '$.nimi.fi') AS name FROM Tili WHERE numero IN (${list.join(',')})`,
  )) {
    out.set(Number(row.numero), String(row.name || ''))
  }
  return out
}

/** Balance at `date` of posted lines: liability credit - debit, receivable debit - credit. */
function balanceAt(db: SqliteDb, account: number, date: string, debitPositive: boolean): number {
  const row = db.get<{ d: number | null; k: number | null }>(
    `SELECT SUM(Vienti.debetsnt) AS d, SUM(Vienti.kreditsnt) AS k FROM Vienti
     JOIN Tosite ON Tosite.id = Vienti.tosite
     WHERE Tosite.tila >= 100 AND Vienti.tili = ? AND Vienti.pvm <= ?`,
    [account, date],
  )
  const d = Number(row?.d || 0)
  const k = Number(row?.k || 0)
  return debitPositive ? d - k : k - d
}

/** Cash-basis eras (418 sales on BLM, 428 purchases on ALM) still open at `date`. */
function openParkedAt(db: SqliteDb, date: string, sales: boolean): VatOpenItem[] {
  const account = sales ? parkedPayableAccount(db) : parkedReceivableAccount(db)
  const code = sales ? 418 : 428
  const starters = db.all<{
    id: number
    date: string
    doc: number | null
    series: string | null
    voucher_id: number
    partner: string | null
  }>(
    `SELECT Vienti.id AS id, Tosite.pvm AS date, Tosite.tunniste AS doc, Tosite.sarja AS series,
            Tosite.id AS voucher_id, COALESCE(Kumppani.nimi, '') AS partner
     FROM Vienti JOIN Tosite ON Tosite.id = Vienti.tosite
     LEFT JOIN Kumppani ON Kumppani.id = COALESCE(Vienti.kumppani, Tosite.kumppani)
     WHERE Tosite.tila >= 100 AND Vienti.id = Vienti.eraid AND Vienti.tili = ? AND Vienti.alvkoodi = ?
       AND Tosite.pvm <= ?
     ORDER BY Tosite.pvm, Tosite.tunniste`,
    [account, code, date],
  )
  const out: VatOpenItem[] = []
  for (const s of starters) {
    const sum = db.get<{ d: number | null; k: number | null }>(
      `SELECT SUM(Vienti.debetsnt) AS d, SUM(Vienti.kreditsnt) AS k FROM Vienti
       JOIN Tosite ON Tosite.id = Vienti.tosite
       WHERE Tosite.tila >= 100 AND Vienti.eraid = ? AND Vienti.pvm <= ?`,
      [s.id, date],
    )
    const d = Number(sum?.d || 0)
    const k = Number(sum?.k || 0)
    const open = sales ? k - d : d - k
    if (!open) continue
    out.push({
      voucher: voucherLabel(s.doc == null ? null : Number(s.doc), String(s.series || ''), Number(s.voucher_id)),
      partner: String(s.partner || ''),
      date: String(s.date),
      tax_cents: open,
    })
  }
  return out
}

/** Everything `buildVatPdf` prints, read after the return voucher `voucherId` is saved. */
export function vatReport(db: SqliteDb, summary: VatSummary, voucherId: number, today: string): VatReport {
  const settings = getSettings(db, ['Nimi', 'Ytunnus', 'Harjoitus', 'VeroOmaViite'])
  const voucher = db.get<{ tunniste: number | null; sarja: string | null; pvm: string }>(
    'SELECT tunniste, sarja, pvm FROM Tosite WHERE id = ?',
    [voucherId],
  )
  const label = voucherLabel(voucher?.tunniste ?? null, String(voucher?.sarja || ''), voucherId)
  const labels = (line: VatDetailLine) =>
    line.voucher_id === voucherId || line.voucher_id === 0
      ? label
      : voucherLabel(line.doc_number, line.series, line.voucher_id)

  const liability = vatPayableAccount(db)
  const receivable = vatReceivableAccount(db)
  const lines = db.all<{ tili: number; debetsnt: number | null; kreditsnt: number | null; alvkoodi: number | null; selite: string | null }>(
    'SELECT tili, debetsnt, kreditsnt, alvkoodi, selite FROM Vienti WHERE tosite = ? ORDER BY rivi, id',
    [voucherId],
  )
  const names = accountNames(db, [liability, receivable, ...lines.map((l) => Number(l.tili))])
  let settlement: VatReport['settlement'] = null
  const posting: VatPostingLine[] = lines.map((l) => {
    const account = Number(l.tili)
    const debit = Number(l.debetsnt || 0)
    const credit = Number(l.kreditsnt || 0)
    let role: VatPostingRole = 'other'
    if (Number(l.alvkoodi) === 901) {
      if (account === liability) role = 'tax'
      else if (account === receivable) role = 'deduction'
      else {
        role = credit > debit ? 'payable' : 'refund'
        settlement = { account, name: names.get(account) || '', cents: Math.abs(credit - debit) }
      }
    }
    return {
      account,
      name: names.get(account) || '',
      debit_cents: debit,
      credit_cents: credit,
      role,
      description: cleanMessage(String(l.selite || '')),
    }
  })

  const leftovers = [
    { account: liability, cents: balanceAt(db, liability, summary.end_date, false) },
    { account: receivable, cents: balanceAt(db, receivable, summary.end_date, true) },
  ]
    .filter((b) => b.cents !== 0)
    .map((b) => ({ ...b, name: names.get(b.account) || '' }))

  return {
    company: settings.Nimi || '',
    business_id: settings.Ytunnus || '',
    practice: isPracticeValue(settings.Harjoitus),
    start_date: summary.start_date,
    end_date: summary.end_date,
    due_date: summary.due_date,
    cash_basis: summary.cash_basis,
    made: today,
    voucher: label,
    voucher_date: String(voucher?.pvm || summary.end_date),
    boxes: summary.boxes,
    payable_cents: summary.vat_payable_cents,
    groups: groupVatLines(summary.detail, labels),
    posting,
    leftovers,
    settlement,
    tax_reference: (settings.VeroOmaViite || '').trim(),
    open_sales: summary.cash_basis ? openParkedAt(db, summary.end_date, true) : null,
    open_purchases: summary.cash_basis ? openParkedAt(db, summary.end_date, false) : null,
  }
}
