/**
 * An invented consulting company for the home-page screenshots (`testdb/tilari-demo.kitsas`):
 * three years of ordinary bookkeeping (with some deposit interest and a grant as other income), two closed years with income tax and a dividend each, and
 * the company documents linked on the company page. Every name, date and figure is invented (the
 * repo is public). Rows are inserted the way Kitsas stores them, like the other test books.
 */
import { corporateTaxRate } from '../corporateTax'
import { saveChanges } from '../modules/company/domain/overview'
import type { CompanyChanges } from '../modules/company/domain/types'
import { buildNewBook, PRACTICE_BUSINESS_ID } from '../newBook/createBook'
import { SqliteDb } from '../sqlite'
import {
  TYPE_ATTACHMENT_NOTE,
  TYPE_EXPENSE,
  TYPE_INCOME,
  TYPE_INCOME_TAX,
  TYPE_OPENING,
  TYPE_OTHER,
  TYPE_TRANSFER,
} from '../vouchers'

export const DEMO_COMPANY = 'Esimerkki Konsultointi Oy'

const E = 100 // euro in cents
const BANK = 1910
const SALES = 3000
const VAT_PAYABLE = 2939
const VAT_RECEIVABLE = 1763
const TAX_PAYABLE = 2968
const TAX_PREPAID = 9900
const TAX_PERIOD = 9940
const RETAINED = 2251
const DISTRIBUTION = 2261
const WITHHOLDING = 2921
const INTEREST_INCOME = 9230
const GRANTS = 3800

type Line = {
  account: number
  debit?: number
  credit?: number
  vatCode?: number
  vatPct?: number
  partner?: string
  description?: string
}

/** Net sales per month before the year's growth: a quiet July, a busy autumn. */
const SALES_BY_MONTH = [7_800, 8_200, 9_100, 8_600, 9_400, 8_800, 3_200, 6_900, 9_800, 10_200, 9_600, 7_400]
const GROWTH: Record<number, number> = { 2024: 0.85, 2025: 1, 2026: 1.12 }
const CLIENTS = ['Esimerkki Asiakas Oy', 'Testi Teknologia Oy', 'Malli Palvelut Oy']
/** The last month booked in the running year. */
const LAST_MONTH = { year: 2026, month: 11 }

const vatPctOn = (date: string) => (date < '2024-09-01' ? 24 : 25.5)
const cents = (euros: number) => Math.round(euros * E)
const iso = (year: number, month: number, day: number) =>
  `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`

export async function buildDemoBook(): Promise<SqliteDb> {
  const bytes = await buildNewBook({
    name: DEMO_COMPANY,
    businessId: PRACTICE_BUSINESS_ID,
    yearStart: '2024-01-01',
    yearEnd: '2024-12-31',
    vatLiable: true,
    vatPeriod: 3,
    practice: true,
  })
  const db = await SqliteDb.fromBytes(bytes)
  for (const year of [2025, 2026]) {
    db.run('INSERT INTO Tilikausi (alkaa, loppuu, json) VALUES (?, ?, ?)', [`${year}-01-01`, `${year}-12-31`, '{}'])
  }

  const partners: Record<string, number> = {}
  const partner = (name: string): number =>
    (partners[name] ??= db.run('INSERT INTO Kumppani (nimi, json) VALUES (?, ?)', [name, '{}']).lastInsertRowid)
  const numbers: Record<number, number> = {}
  const voucher = (date: string, type: number, title: string, lines: Line[], files: string[] = []): number => {
    const year = Number(date.slice(0, 4))
    numbers[year] = (numbers[year] ?? 0) + 1
    const id = db.run('INSERT INTO Tosite (pvm, tyyppi, tila, tunniste, otsikko, json) VALUES (?, ?, ?, ?, ?, ?)', [
      date,
      type,
      100,
      numbers[year],
      title,
      '{}',
    ]).lastInsertRowid
    lines.forEach((line, i) => {
      db.run(
        `INSERT INTO Vienti (rivi, tosite, pvm, tili, kohdennus, selite, debetsnt, kreditsnt, alvkoodi, alvprosentti, kumppani)
         VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
        [
          i + 1,
          id,
          date,
          line.account,
          line.description ?? title,
          line.debit ?? 0,
          line.credit ?? 0,
          line.vatCode ?? 0,
          line.vatPct ?? 0,
          line.partner ? partner(line.partner) : null,
        ],
      )
    })
    for (const name of files) {
      db.run('INSERT INTO Liite (tosite, nimi, roolinimi, tyyppi, data) VALUES (?, ?, NULL, ?, ?)', [
        id,
        name,
        'application/pdf',
        new TextEncoder().encode(`%PDF-1.4 ${name}`),
      ])
    }
    return id
  }

  /** A sale paid to the bank: net to sales, VAT to Arvonlisäverovelka. */
  const sale = (date: string, net: number, client: string, title: string) => {
    const pct = vatPctOn(date)
    const vat = Math.round((net * pct) / 100)
    voucher(date, TYPE_INCOME, title, [
      { account: BANK, debit: net + vat, partner: client },
      { account: SALES, credit: net, vatCode: 11, vatPct: pct, partner: client },
      { account: VAT_PAYABLE, credit: vat, vatCode: 111, vatPct: pct, description: `${title} ALV` },
    ])
  }
  /** An expense paid from the bank; VAT deductible when `vat` is set. */
  const expense = (date: string, account: number, net: number, supplier: string, title: string, vat = true) => {
    const pct = vatPctOn(date)
    const tax = vat ? Math.round((net * pct) / 100) : 0
    const lines: Line[] = [{ account, debit: net, vatCode: vat ? 21 : 0, vatPct: vat ? pct : 0, partner: supplier }]
    if (tax) lines.push({ account: VAT_RECEIVABLE, debit: tax, vatCode: 121, vatPct: pct, description: `${title} ALV` })
    lines.push({ account: BANK, credit: net + tax, partner: supplier })
    voucher(date, TYPE_EXPENSE, title, lines)
  }
  /** Sum of a set of accounts' (debit - credit) over a date range, posted lines. */
  const net = (accounts: string, from: string, to: string): number =>
    Number(
      db.get<{ s: number }>(
        `SELECT COALESCE(SUM(COALESCE(debetsnt,0) - COALESCE(kreditsnt,0)), 0) AS s FROM Vienti
         WHERE (${accounts}) AND pvm BETWEEN ? AND ?`,
        [from, to],
      )!.s,
    )

  voucher('2024-01-01', TYPE_OPENING, 'Tilinavaus', [
    { account: BANK, debit: 2_500 * E },
    { account: 2001, credit: 2_500 * E },
  ])

  const docs: CompanyChanges['add'] = []
  const doc = (date: string, title: string, file: string, kind: string, period: string | null) => {
    const id = voucher(date, TYPE_ATTACHMENT_NOTE, title, [], [file])
    docs.push({ kind, period_ends: period, voucher_id: id })
  }
  doc('2024-01-02', 'Yhtiöjärjestys', 'yhtiojarjestys.pdf', 'articles', null)
  doc('2024-01-02', 'Osakeluettelo', 'osakeluettelo.pdf', 'shareholder_register', null)

  for (const year of [2024, 2025, 2026]) {
    const prepaid = { 2024: 1_050, 2025: 1_300, 2026: 1_500 }[year]!
    for (let month = 1; month <= 12; month += 1) {
      if (year === LAST_MONTH.year && month > LAST_MONTH.month) break
      const client = CLIENTS[(month + year) % CLIENTS.length]
      sale(iso(year, month, 20), cents(SALES_BY_MONTH[month - 1] * GROWTH[year]), client, `Konsultointi ${month}/${year}`)
      if (month % 4 === 0) sale(iso(year, month, 27), cents(1_450 * GROWTH[year]), CLIENTS[(month + year + 1) % 3], `Koulutuspäivä ${month}/${year}`)
      expense(iso(year, month, 3), 7230, 650 * E, 'Esimerkki Toimitilat Oy', 'Toimistovuokra', false)
      expense(iso(year, month, 5), 7660, 189 * E, 'Ohjelmisto Esimerkki Oy', 'Ohjelmistotilaukset')
      expense(iso(year, month, 8), 8380, 230 * E, 'Tilitoimisto Malli Oy', 'Kirjanpito')
      expense(iso(year, month, 12), 8510, 39 * E, 'Puhelin Esimerkki Oy', 'Matkapuhelin')
      expense(iso(year, month, 28), 8560, 9 * E, 'Pankki Esimerkki', 'Palvelumaksut', false)
      voucher(iso(year, month, 23), TYPE_TRANSFER, 'Ennakkovero', [
        { account: TAX_PREPAID, debit: prepaid * E },
        { account: BANK, credit: prepaid * E },
      ])
      if (month % 3 === 2) expense(iso(year, month, 15), 7800, (380 + month * 15) * E, 'Matkat Esimerkki Oy', 'Asiakasmatka', false)
      if (month === 3) expense(iso(year, month, 14), 7000, 890 * E, 'Koulutus Malli Oy', 'Koulutus')
      if (month === 1) expense(iso(year, month, 15), 8580, 480 * E, 'Vakuutus Esimerkki', 'Vastuuvakuutus', false)
      if (month === 1) expense(iso(year, month, 16), 8480, 120 * E, 'Yrittäjäyhdistys Esimerkki', 'Jäsenmaksu', false)
      // Other income for the summary report: deposit interest each quarter (rahoitustuotot, tyyppi C).
      if (month % 3 === 0) {
        voucher(iso(year, month, 30), TYPE_OTHER, `Talletuskorko ${month / 3}/${year}`, [
          { account: BANK, debit: (40 + month * 3 + (year - 2024) * 25) * E },
          { account: INTEREST_INCOME, credit: (40 + month * 3 + (year - 2024) * 25) * E },
        ])
      }
      // A one-off grant (liiketoiminnan muut tuotot, tyyppi C).
      if (year === 2025 && month === 9) {
        voucher(iso(year, month, 18), TYPE_OTHER, 'Kehittämisavustus', [
          { account: BANK, debit: 2_400 * E },
          { account: GRANTS, credit: 2_400 * E },
        ])
      }
      if (year === 2025 && month === 2) expense(iso(year, month, 10), 7680, 1_640 * E, 'Laitekauppa Malli Oy', 'Kannettava tietokone')
      // The quarter's VAT, paid on the 12th of the second month after it.
      if (month % 3 === 2 && !(year === 2024 && month === 2)) {
        const qEndMonth = month - 2 <= 0 ? month + 10 : month - 2
        const qYear = month - 2 <= 0 ? year - 1 : year
        const from = iso(qYear, qEndMonth - 2, 1)
        const to = iso(qYear, qEndMonth, 31)
        // VAT-coded lines only: an earlier quarter's payment inside these dates is not this quarter's VAT.
        const payable = -net(`tili = ${VAT_PAYABLE} AND alvkoodi = 111`, from, to)
        const receivable = net(`tili = ${VAT_RECEIVABLE} AND alvkoodi = 121`, from, to)
        voucher(iso(year, month, 12), TYPE_TRANSFER, `Arvonlisävero ${qEndMonth / 3}/${qYear}`, [
          { account: VAT_PAYABLE, debit: payable },
          { account: VAT_RECEIVABLE, credit: receivable },
          { account: BANK, credit: payable - receivable },
        ])
      }
    }
  }

  // Closed years: income tax at the year's corporate rate, the rest after prepayments paid in the next summer.
  for (const year of [2024, 2025]) {
    const from = `${year}-01-01`
    const to = `${year}-12-31`
    const profit = -net("CAST(tili AS text) >= '3' AND tili NOT IN (9900, 9940)", from, to)
    const tax = Math.round(profit * corporateTaxRate(to))
    const rest = tax - net(`tili = ${TAX_PREPAID}`, from, to)
    voucher(to, TYPE_INCOME_TAX, `Tuloverot ${year}`, [
      { account: TAX_PERIOD, debit: rest },
      { account: TAX_PAYABLE, credit: rest },
    ])
    voucher(`${year + 1}-07-11`, TYPE_TRANSFER, `Jäännösvero ${year}`, [
      { account: TAX_PAYABLE, debit: rest },
      { account: BANK, credit: rest },
    ])
  }
  db.run("INSERT OR REPLACE INTO Asetus (avain, arvo) VALUES ('TilitPaatetty', '2025-12-31')")

  // Each closed year: statements, minutes, tax return, AGM with a dividend, tax decision.
  const owner = 'Matti Meikäläinen'
  for (const [year, dividend] of [[2024, 20_000], [2025, 25_000]] as const) {
    const period = `${year}-12-31`
    const y = year + 1
    doc(`${y}-03-19`, `Tilinpäätös ${year} allekirjoitettu`, `tilinpaatos-${year}.pdf`, 'financial_statements', period)
    doc(`${y}-03-19`, `Hallituksen kokous ${y}`, `hallitus-${y}-03.pdf`, 'board_minutes', period)
    doc(`${y}-04-09`, `Veroilmoitus 6B ${year}`, `veroilmoitus-6b-${year}.pdf`, 'tax_return_6b', period)
    doc(`${y}-05-20`, `Varsinainen yhtiökokous ${y}`, `yhtiokokous-${y}.pdf`, 'agm_minutes', period)
    voucher(`${y}-05-20`, TYPE_TRANSFER, `Osingonjakopäätös ${year}`, [
      { account: RETAINED, debit: dividend * E },
      { account: DISTRIBUTION, credit: dividend * E },
    ])
    const withholding = Math.round(dividend * E * 0.075)
    voucher(`${y}-05-28`, TYPE_OTHER, `Osingon maksu ${year}`, [
      { account: DISTRIBUTION, debit: dividend * E },
      { account: WITHHOLDING, credit: withholding, partner: owner, description: 'Ennakonpidätys 7,5 %' },
      { account: BANK, credit: dividend * E - withholding, partner: owner },
    ])
    voucher(`${y}-06-12`, TYPE_TRANSFER, `Osingon ennakonpidätys ${year}`, [
      { account: WITHHOLDING, debit: withholding },
      { account: BANK, credit: withholding },
    ])
    // The 2025 payment's annual report is filed; the 2026 one is due in January 2027.
    if (year === 2024) doc('2026-01-22', 'Osinkojen vuosi-ilmoitus 2025', 'osingot-vuosi-ilmoitus-2025.pdf', 'dividend_annual_report', period)
    doc(`${y}-10-29`, `Verotuspäätös ${year}`, `verotuspaatos-${year}.pdf`, 'tax_decision', period)
  }

  // Numbers run by date within each fiscal year, as they would after posting day by day.
  for (const year of [2024, 2025, 2026]) {
    const ids = db.all<{ id: number }>(
      "SELECT id FROM Tosite WHERE tila >= 100 AND pvm BETWEEN ? AND ? ORDER BY pvm, id",
      [`${year}-01-01`, `${year}-12-31`],
    )
    ids.forEach((row, i) => db.run('UPDATE Tosite SET tunniste = ? WHERE id = ?', [i + 1, row.id]))
  }

  saveChanges(
    db,
    {
      add: docs,
      shareholders: [{ partner_id: partner(owner), kind: 'person', resident: true, holdings: [{ from: '2024-01-01', shares: 100 }] }],
    },
    '2026-12-01T09:00:00Z',
  )
  return db
}
