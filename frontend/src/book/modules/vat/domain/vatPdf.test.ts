import { writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { registerPostingHooks } from '../../../kernel/postingHooks'
import { saveVoucher } from '../../../posting'
import { SqliteDb } from '../../../sqlite'
import { getVoucher } from '../../../vouchers'
import { allPostingHooks } from '../../registry'
import { createVatReturn, computeVatDetailed } from './vat'
import type { VatDetailLine } from './vat'
import { boxExplanation, buildVatPdf, calculationLines, paymentLines, periodName, rangeText, vatPdfPages } from './vatPdf'
import { cleanMessage, groupVatLines, vatReport, type VatReport } from './vatReport'
import type { PdfItem, PdfText } from '../../../../shared/textPdf'

registerPostingHooks(allPostingHooks())

/** An invented company book (names, amounts and dates made up). */
async function inventedBook(opts: { cashBasis?: boolean } = {}): Promise<SqliteDb> {
  const db = await SqliteDb.empty()
  db.run(`CREATE TABLE Asetus (avain TEXT PRIMARY KEY, arvo TEXT)`)
  db.run(`CREATE TABLE Tilikausi (alkaa TEXT PRIMARY KEY, loppuu TEXT, json TEXT)`)
  db.run(`CREATE TABLE Tili (numero INTEGER PRIMARY KEY, tyyppi TEXT, iban TEXT, json TEXT)`)
  db.run(`CREATE TABLE Kumppani (id INTEGER PRIMARY KEY, nimi TEXT, alvtunnus TEXT, json TEXT)`)
  db.run(`CREATE TABLE Kohdennus (id INTEGER PRIMARY KEY, tyyppi INTEGER, kuuluu INTEGER, json TEXT)`)
  db.run(`INSERT INTO Kohdennus (id, tyyppi, kuuluu, json) VALUES (0, 0, NULL, '{}')`)
  db.run(`CREATE TABLE Tosite (
    id INTEGER PRIMARY KEY, pvm TEXT, tyyppi INTEGER, tila INTEGER, tunniste INTEGER,
    sarja TEXT, otsikko TEXT, kumppani INTEGER, laskupvm TEXT, erapvm TEXT, viite TEXT, json TEXT)`)
  db.run(`CREATE TABLE Vienti (
    id INTEGER PRIMARY KEY, rivi INTEGER, tosite INTEGER, tyyppi INTEGER, pvm TEXT, tili INTEGER,
    kohdennus INTEGER, selite TEXT, debetsnt INTEGER, kreditsnt INTEGER, eraid INTEGER,
    alvprosentti REAL, alvkoodi INTEGER, kumppani INTEGER, jaksoalkaa TEXT, jaksoloppuu TEXT,
    arkistotunnus TEXT, json TEXT)`)
  db.run(`CREATE TABLE Tositeloki (id INTEGER PRIMARY KEY, tosite INTEGER, data TEXT, userid INTEGER, tila INTEGER)`)
  db.run(`CREATE TABLE Liite (id INTEGER PRIMARY KEY, tosite INTEGER, nimi TEXT, roolinimi TEXT, tyyppi TEXT, sha TEXT, data BLOB)`)
  const settings: Record<string, string> = {
    KpVersio: '24',
    AlvKausi: '1',
    AlvVelvollinen: 'ON',
    AlvAlkaa: '2031-01-01',
    MaksuAlvAlkaa: opts.cashBasis ? '2031-01-01' : '',
    AlvMaksettava: '2922',
    AlvPalautettava: '1762',
    Nimi: 'Esimerkki Oy',
    Ytunnus: '1234567-8',
    VeroOmaViite: 'RF00 1234 5678',
  }
  for (const [k, v] of Object.entries(settings)) db.run('INSERT INTO Asetus (avain, arvo) VALUES (?, ?)', [k, v])
  db.run(`INSERT INTO Tilikausi (alkaa, loppuu, json) VALUES ('2031-01-01', '2031-12-31', '{}')`)
  for (const [n, t, name] of [
    [1910, 'AR', 'Pankkitili'],
    [1701, 'AO', 'Myyntisaamiset'],
    [1762, 'AS', 'Muut saamiset'],
    [1763, 'AL', 'Arvonlisäverosaamiset'],
    [17631, 'ALM', 'Maksuperusteinen ALV-saaminen'],
    [2871, 'BO', 'Ostovelat'],
    [2920, 'BV', 'Verovelka (oma-aloitteiset verot)'],
    [2922, 'BS', 'Muut velat'],
    [2939, 'BL', 'Arvonlisäverovelka'],
    [29391, 'BLM', 'Maksuperusteinen ALV-velka'],
    [3000, 'C', 'Myynti'],
    [3010, 'C', 'Kirjamyynti'],
    [3050, 'C', 'Myynti ulkomaille'],
    [4000, 'D', 'Ostot'],
    [7600, 'D', 'Ohjelmistokulut'],
  ] as const) {
    db.run('INSERT INTO Tili (numero, tyyppi, json) VALUES (?, ?, ?)', [n, t, JSON.stringify({ nimi: { fi: name } })])
  }
  return db
}

function post(db: SqliteDb, date: string, partner: string, entries: Parameters<typeof saveVoucher>[1]['entries']) {
  return saveVoucher(db, { date, type: 0, status: 100, title: '', partner, entries })
}

/** A month with sales at two rates, purchases, EU services and a zero-rate sale. */
function inventedMonth(db: SqliteDb) {
  post(db, '2031-03-03', 'Asiakas Alfa Oy', [
    { account: 1910, debit_cents: 251000 },
    { account: 3000, credit_cents: 200000, vat_code: 11, vat_percent: 25.5, description: 'IBAN-maksu viitteellä 12345' },
    { account: 2939, credit_cents: 51000, vat_code: 111, vat_percent: 25.5, description: 'IBAN-maksu viitteellä 12345' },
  ])
  post(db, '2031-03-09', 'Beta Kauppa', [
    { account: 1910, debit_cents: 11350 },
    { account: 3010, credit_cents: 10000, vat_code: 11, vat_percent: 13.5, description: 'Kirjatilaus maaliskuu' },
    { account: 2939, credit_cents: 1350, vat_code: 111, vat_percent: 13.5, description: 'Kirjatilaus maaliskuu' },
  ])
  post(db, '2031-03-12', 'Gamma Tarvike Oy', [
    { account: 4000, debit_cents: 4000, vat_code: 21, vat_percent: 25.5, description: 'Korttimaksu saajalle Gamma Tarvike Oy' },
    { account: 1763, debit_cents: 1020, vat_code: 221, vat_percent: 25.5, description: 'Korttimaksu saajalle Gamma Tarvike Oy' },
    { account: 1910, credit_cents: 5020 },
  ])
  post(db, '2031-03-15', 'Delta Software Ltd', [
    { account: 7600, debit_cents: 2000, vat_code: 25, vat_percent: 25.5, description: 'Pilvipalvelu 3/2031' },
    { account: 1763, debit_cents: 510, vat_code: 225, vat_percent: 25.5 },
    { account: 2939, credit_cents: 510, vat_code: 125, vat_percent: 25.5 },
    { account: 1910, credit_cents: 2000 },
  ])
  post(db, '2031-03-20', 'Epsilon AB', [
    { account: 1910, debit_cents: 30000 },
    { account: 3050, credit_cents: 30000, vat_code: 19, vat_percent: 0, description: 'Konsultointi' },
  ])
}

function texts(pages: PdfItem[][]): PdfText[] {
  return pages.flat().filter((i): i is PdfText => 'text' in i)
}

function pageTexts(pages: PdfItem[][]): string[][] {
  return pages.map((p) => p.filter((i): i is PdfText => 'text' in i).map((t) => t.text))
}

function reportOf(db: SqliteDb, id: number, start: string, end: string): VatReport {
  const { summary } = computeVatDetailed(db, start, end)
  const detail = summary.detail.map((d) => (d.voucher_id === 0 ? { ...d, voucher_id: id } : d))
  return vatReport(db, { ...summary, detail }, id, '2031-04-02')
}

describe('cleanMessage', () => {
  it('drops bank boilerplate and bare references, keeps real messages', () => {
    expect(cleanMessage('IBAN-maksu viitteellä 1234561')).toBe('')
    expect(cleanMessage('IBAN-maksu viestillä Autopaikka 12')).toBe('Autopaikka 12')
    expect(cleanMessage('Maksu vastaanottajalle Esimerkki Oy viitteellä RF18 5390 0054')).toBe('')
    expect(cleanMessage('Korttimaksu saajalle Kahvila Kuppi')).toBe('')
    expect(cleanMessage('RF18 5390 0054')).toBe('')
    expect(cleanMessage('1234 5678')).toBe('')
    expect(cleanMessage('Vuokra 4/2031')).toBe('Vuokra 4/2031')
    expect(cleanMessage('Maksuperusteinen ALV maksu Lasku 17')).toBe('Lasku 17')
    expect(cleanMessage('Asiakas Alfa Oy', 'Asiakas Alfa Oy')).toBe('')
  })
})

describe('groupVatLines', () => {
  const line = (over: Partial<VatDetailLine>): VatDetailLine => ({
    date: '2031-03-01',
    voucher_id: 1,
    doc_number: 1,
    series: '',
    account: 3000,
    account_name: 'Myynti',
    partner_name: 'Asiakas',
    description: '',
    vat_code: 11,
    vat_percent: 25.5,
    debit_cents: 0,
    credit_cents: 0,
    ...over,
  })
  it('merges a net line and its VAT line into one row, each transaction once', () => {
    const groups = groupVatLines(
      [
        line({ credit_cents: 10000 }),
        line({ account: 2939, vat_code: 111, credit_cents: 2550 }),
        line({ credit_cents: 2000 }),
        line({ account: 2939, vat_code: 111, credit_cents: 510 }),
        line({ voucher_id: 2, doc_number: 2, account: 1763, vat_code: 221, debit_cents: 255, partner_name: 'Toimittaja' }),
        line({ voucher_id: 2, doc_number: 2, account: 4000, account_name: 'Ostot', vat_code: 21, debit_cents: 1000, partner_name: 'Toimittaja' }),
      ],
      (l) => String(l.doc_number),
    )
    expect(groups.map((g) => [g.letter, g.title])).toEqual([
      ['2A', 'Myynnit, 25,5 %'],
      ['2B', 'Ostot, joiden vero vähennetään'],
    ])
    expect(groups[0].rows.map((r) => [r.net_cents, r.tax_cents, r.gross_cents])).toEqual([
      [10000, 2550, 12550],
      [2000, 510, 2510],
    ])
    expect(groups[1].rows.map((r) => [r.net_cents, r.tax_cents, r.gross_cents, r.what])).toEqual([[1000, 255, 1255, 'Ostot']])
    expect(groups[0].tax_cents).toBe(3060)
  })

  it('reports cash-basis tax realized on payment once, net from the rate; skips 901 and 418', () => {
    const groups = groupVatLines(
      [
        line({ vat_code: 18, credit_cents: 10000 }),
        line({ account: 29391, vat_code: 418, credit_cents: 2550 }),
        line({ voucher_id: 3, account: 29391, vat_code: 901, debit_cents: 2550, description: 'Maksuperusteinen ALV maksu Lasku 5' }),
        line({ voucher_id: 3, account: 2939, account_name: 'Arvonlisäverovelka', vat_code: 118, credit_cents: 2550, description: 'Maksuperusteinen ALV maksu Lasku 5' }),
      ],
      (l) => String(l.voucher_id),
    )
    expect(groups).toHaveLength(1)
    expect(groups[0].rows).toEqual([
      {
        date: '2031-03-01',
        voucher: '3',
        who: 'Asiakas',
        what: 'maksettu myyntilasku · Lasku 5',
        net_cents: 10000,
        tax_cents: 2550,
        gross_cents: 12550,
      },
    ])
  })
})

describe('period texts', () => {
  it('names months, quarters and years', () => {
    expect(periodName('2031-03-01', '2031-03-31')).toBe('Maaliskuu 2031')
    expect(periodName('2031-04-01', '2031-06-30')).toBe('2. neljännes 2031')
    expect(periodName('2031-01-01', '2031-12-31')).toBe('Vuosi 2031')
    expect(periodName('2031-03-05', '2031-03-31')).toBe('')
    expect(rangeText('2031-03-01', '2031-03-31')).toBe('1.3.–31.3.2031')
    expect(rangeText('2031-03-01', '2031-03-31', true)).toBe('1.–31.3.2031')
  })
})

describe('buildVatPdf', () => {
  it('prints the sections for an accrual-basis month, with explanations pointing at the right tables', async () => {
    const db = await inventedBook()
    inventedMonth(db)
    const id = createVatReturn(db, '2031-03-01', '2031-03-31', '2031-04-02')
    const report = reportOf(db, id, '2031-03-01', '2031-03-31')
    expect(report.groups.map((g) => `${g.letter} ${g.title}`)).toEqual([
      '2A Myynnit, 25,5 %',
      '2B Myynnit, 13,5 %',
      '2C Ostot, joiden vero vähennetään',
      '2D EU-palveluostot (käännetty verovelvollisuus)',
      '2E Myynnit verokannalla 0 %',
    ])
    expect(boxExplanation(report, 301)).toBe('Myyntien vero (kohta 2A).')
    expect(boxExplanation(report, 302)).toBe('Myyntien vero (kohta 2B).')
    expect(boxExplanation(report, 306)).toBe('EU-yrityksen laskusta itse laskettu vero (kohta 2D).')
    expect(boxExplanation(report, 307)).toBe('Ostojen vero 10,20 (2C) + EU-ostojen vero 5,10 (2D).')
    expect(calculationLines(report).map((l) => `${l.op}|${l.label}|${l.cents}`)).toEqual([
      '|Vero myynnistä|52350',
      '+|Vero EU-palveluostoista|510',
      '–|Vähennettävä vero|1530',
      '=|Maksettava|51330',
    ])
    const all = texts(vatPdfPages(report)).map((t) => t.text)
    expect(all).toContain('ARVONLISÄVEROILMOITUS')
    expect(all).toContain('Maaliskuu 2031  ·  1.3.–31.3.2031')
    expect(all).toContain('Maksettava vero')
    expect(all).toContain('Eräpäivä 12.5.2031 – maksetaan OmaVerossa')
    expect(all).toContain('1  Ilmoita OmaVerossa')
    expect(all).toContain('Muut kentät 0 €.')
    expect(all).toContain('Kenttäkoodit: 301, 302, 306, 307, 309, 314, 308.')
    expect(all).toContain('2  Mistä luvut tulevat')
    expect(all).toContain('3  Kirjaus, tosite ' + report.voucher)
    expect(all).toContain('4  Maksu')
    expect(all).not.toContain('5  Siirtyy seuraaville kausille')
    expect(all.some((t) => t.startsWith('Huom:'))).toBe(false)
    expect(all.some((t) => t.includes('Kirjauksen jälkeen'))).toBe(false)
    // Each transaction once: 5 vouchers -> 5 rows; boilerplate gone, real messages kept.
    expect(report.groups.reduce((n, g) => n + g.rows.length, 0)).toBe(5)
    expect(all.some((t) => t.includes('IBAN-maksu') || t.includes('Korttimaksu'))).toBe(false)
    expect(all).toContain('Kirjamyynti · Kirjatilaus maaliskuu')
    expect(all).toContain('Ohjelmistokulut · Pilvipalvelu 3/2031')
    expect(paymentLines(report)).toEqual([
      'Kun maksat OmaVerossa: kirjaa Debet 2920 Verovelka (oma-aloitteiset verot) 513,30 € / Kredit pankkitili.',
    ])
    // The reference and bank account come with the tax office's own payment details, not from the book.
    expect(all.some((t) => t.includes('viitenumero'))).toBe(false)
    const footer = all.find((t) => t.startsWith('Esimerkki Oy · Arvonlisäveroilmoitus'))
    expect(footer).toBe(`Esimerkki Oy · Arvonlisäveroilmoitus 1.3.–31.3.2031 · tosite ${report.voucher} · laadittu Tilarissa 2.4.2031`)
    expect(all.filter((t) => t.startsWith('Sivu ')).length).toBeGreaterThan(0)

    const pdf = new TextDecoder('latin1').decode(buildVatPdf(report))
    expect(pdf.startsWith('%PDF')).toBe(true)
    if (process.env.VAT_SAMPLE_PDF) writeFileSync(process.env.VAT_SAMPLE_PDF, buildVatPdf(report))
    db.close()
  })

  it('writes the refund wording when deductions exceed the tax', async () => {
    const db = await inventedBook()
    post(db, '2031-03-12', 'Gamma Tarvike Oy', [
      { account: 4000, debit_cents: 10000, vat_code: 21, vat_percent: 25.5 },
      { account: 1763, debit_cents: 2550, vat_code: 221, vat_percent: 25.5 },
      { account: 1910, credit_cents: 12550 },
    ])
    const id = createVatReturn(db, '2031-03-01', '2031-03-31', '2031-04-02')
    const report = reportOf(db, id, '2031-03-01', '2031-03-31')
    const all = texts(vatPdfPages(report)).map((t) => t.text)
    expect(all).toContain('Palautettava vero')
    expect(all).toContain('25,50 €')
    expect(all).toContain('Palautukseen oikeuttava vero')
    expect(all).toContain('Palautus OmaVerosta')
    expect(calculationLines(report).at(-1)).toMatchObject({ label: 'Palautettava', cents: -2550 })
    expect(paymentLines(report)).toEqual([
      'Kun palautus tulee tilille: kirjaa Debet pankkitili / Kredit 2920 Verovelka (oma-aloitteiset verot) 25,50 €.',
    ])
    db.close()
  })

  it('warns when a VAT account is not zero after the entry', async () => {
    const db = await inventedBook()
    inventedMonth(db)
    // An old, unsettled amount on the VAT liability from before the period.
    post(db, '2031-02-10', 'Asiakas Alfa Oy', [
      { account: 1910, debit_cents: 1234 },
      { account: 2939, credit_cents: 1234 },
    ])
    const id = createVatReturn(db, '2031-03-01', '2031-03-31', '2031-04-02')
    const report = reportOf(db, id, '2031-03-01', '2031-03-31')
    expect(report.leftovers).toEqual([{ account: 2939, name: 'Arvonlisäverovelka', cents: 1234 }])
    const all = texts(vatPdfPages(report)).map((t) => t.text)
    expect(all).toContain('Huom: 2939 Arvonlisäverovelka on kirjauksen jälkeen 12,34 €.')
    db.close()
  })

  it('cash basis: reports paid invoices once and lists the unpaid ones to carry forward', async () => {
    const db = await inventedBook({ cashBasis: true })
    const invoice = (date: string, partner: string, net: number, vat: number) =>
      saveVoucher(db, {
        date,
        type: 200,
        status: 100,
        title: 'Lasku',
        partner,
        entries: [
          { account: 1701, debit_cents: net + vat, item_id: -1, new_era: true },
          { account: 3000, credit_cents: net, vat_code: 18, vat_percent: 25.5 },
          { account: 29391, credit_cents: vat, vat_code: 418, vat_percent: 25.5, item_id: -1, new_era: true },
        ],
      })
    const paid = invoice('2031-02-20', 'Asiakas Alfa Oy', 10000, 2550)
    invoice('2031-03-25', 'Zeta Palvelut', 20000, 5100)
    const arEra = getVoucher(db, paid)!.entries.find((e) => e.account === 1701)!.item_id!
    saveVoucher(db, {
      date: '2031-03-05',
      type: 0,
      status: 100,
      title: 'Maksu',
      partner: 'Asiakas Alfa Oy',
      entries: [
        { account: 1910, debit_cents: 12550 },
        { account: 1701, credit_cents: 12550, item_id: arEra },
      ],
    })
    const id = createVatReturn(db, '2031-03-01', '2031-03-31', '2031-04-02')
    const report = reportOf(db, id, '2031-03-01', '2031-03-31')
    expect(report.groups).toHaveLength(1)
    expect(report.groups[0].rows.map((r) => [r.who, r.net_cents, r.tax_cents])).toEqual([['Asiakas Alfa Oy', 10000, 2550]])
    expect(report.open_sales).toEqual([{ voucher: expect.any(String), partner: 'Zeta Palvelut', date: '2031-03-25', tax_cents: 5100 }])
    const all = texts(vatPdfPages(report)).map((t) => t.text)
    expect(all).toContain('Muut kentät 0 €. Maksuperuste: mukana 1.–31.3.2031 maksetut.')
    if (process.env.VAT_SAMPLE_PDF) writeFileSync(`${process.env.VAT_SAMPLE_PDF}.cash.pdf`, buildVatPdf(report))
    expect(all).toContain('5  Siirtyy seuraaville kausille')
    expect(all).toContain('Zeta Palvelut')
    db.close()
  })

  it('says so when no cash-basis invoice is unpaid', async () => {
    const db = await inventedBook({ cashBasis: true })
    inventedMonth(db)
    const id = createVatReturn(db, '2031-03-01', '2031-03-31', '2031-04-02')
    const all = texts(vatPdfPages(reportOf(db, id, '2031-03-01', '2031-03-31'))).map((t) => t.text)
    expect(all).toContain('Maksamattomia ALV-myyntilaskuja 31.3.2031: ei.')
    db.close()
  })

  it('keeps rows together and never leaves a table heading alone at the bottom of a page', async () => {
    const db = await inventedBook()
    for (let i = 0; i < 70; i++) {
      const day = String((i % 28) + 1).padStart(2, '0')
      post(db, `2031-03-${day}`, `Asiakas ${i + 1}`, [
        { account: 1910, debit_cents: 1255 },
        { account: 3000, credit_cents: 1000, vat_code: 11, vat_percent: 25.5, description: `Tilaus numero ${i + 1} pitkällä selitteellä joka rivittyy kahdelle riville taulukossa` },
        { account: 2939, credit_cents: 255, vat_code: 111, vat_percent: 25.5 },
      ])
      if (i % 3 === 0) {
        post(db, `2031-03-${day}`, `Toimittaja ${i + 1}`, [
          { account: 4000, debit_cents: 400, vat_code: 21, vat_percent: 25.5 },
          { account: 1763, debit_cents: 102, vat_code: 221, vat_percent: 25.5 },
          { account: 1910, credit_cents: 502 },
        ])
      }
    }
    const id = createVatReturn(db, '2031-03-01', '2031-03-31', '2031-04-02')
    const report = reportOf(db, id, '2031-03-01', '2031-03-31')
    const pages = vatPdfPages(report)
    if (process.env.VAT_SAMPLE_PDF) writeFileSync(`${process.env.VAT_SAMPLE_PDF}.long.pdf`, buildVatPdf(report))
    expect(pages.length).toBeGreaterThan(2)
    const BOTTOM = 58
    for (const page of pages) {
      const items = page.filter((i): i is PdfText => 'text' in i && i.y > 40)
      // Nothing drawn below the bottom margin except the footer.
      expect(items.every((t) => t.y >= BOTTOM - 12)).toBe(true)
      // A heading is followed on the same page by its column header and at least one row.
      // A table heading is followed on the same page by its column header and a row.
      for (const h of items.filter((t) => /^2[A-Z] {2}/.test(t.text))) {
        expect(items.filter((t) => t.y < h.y - 2).length).toBeGreaterThan(8)
      }
      for (const h of items.filter((t) => /^\d {2}/.test(t.text))) {
        expect(items.filter((t) => t.y < h.y - 2).length).toBeGreaterThan(0)
      }
    }
    // Every row's partner appears exactly once; each row's cells are on one page.
    const perPage = pageTexts(pages)
    for (let i = 1; i <= 70; i++) {
      const name = `Asiakas ${i}`
      const hits = perPage.map((p) => p.filter((t) => t === name).length)
      expect(hits.reduce((a, b) => a + b, 0)).toBe(1)
      const page = hits.findIndex((n) => n === 1)
      expect(perPage[page].some((t) => t.startsWith(`Myynti · Tilaus numero ${i} `))).toBe(true)
    }
    expect(texts(pages).at(-1)!.text).toBe(`Sivu ${pages.length}/${pages.length}`)
    db.close()
  })
})

/**
 * Writes an invented `.kitsas` with an open November 2026 VAT period for a demo:
 * `VAT_DEMO_BOOK=/path/alv-demo.kitsas npx vitest run src/book/modules/vat/domain/vatPdf.test.ts`.
 */
describe.skipIf(!process.env.VAT_DEMO_BOOK)('demo book', () => {
  it('writes the demo book', async () => {
    const { buildNewBook, PRACTICE_BUSINESS_ID } = await import('../../../newBook/createBook')
    const bytes = await buildNewBook({
      name: 'Esimerkki Oy',
      businessId: PRACTICE_BUSINESS_ID,
      yearStart: '2026-01-01',
      yearEnd: '2026-12-31',
      vatLiable: true,
      vatPeriod: 1,
      practice: false,
    })
    const db = await SqliteDb.fromBytes(bytes)
    for (const [k, v] of [
      ['AlvAlkaa', '2026-11-01'],
      ['VeroOmaViite', 'RF00 1234 5678'],
    ]) db.run('INSERT OR REPLACE INTO Asetus (avain, arvo) VALUES (?, ?)', [k, v])
    const voucher = (date: string, type: number, title: string, partner: string, entries: Parameters<typeof saveVoucher>[1]['entries']) =>
      saveVoucher(db, { date, type, status: 100, title, partner, entries })
    voucher('2026-11-03', 200, 'Konsultointi lokakuu', 'Asiakas Alfa Oy', [
      { account: 1910, debit_cents: 376500 },
      { account: 3000, credit_cents: 300000, vat_code: 11, vat_percent: 25.5, description: 'IBAN-maksu viitteellä 12345' },
      { account: 2939, credit_cents: 76500, vat_code: 111, vat_percent: 25.5, description: 'IBAN-maksu viitteellä 12345' },
    ])
    voucher('2026-11-06', 200, 'Koulutus', 'Beta Kauppa', [
      { account: 1910, debit_cents: 62750 },
      { account: 3000, credit_cents: 50000, vat_code: 11, vat_percent: 25.5, description: 'Koulutuspäivä 5.11.' },
      { account: 2939, credit_cents: 12750, vat_code: 111, vat_percent: 25.5, description: 'Koulutuspäivä 5.11.' },
    ])
    voucher('2026-11-12', 100, 'Tilitoimisto', 'Gamma Tilit Oy', [
      { account: 8380, debit_cents: 12000, vat_code: 21, vat_percent: 25.5, description: 'Korttimaksu saajalle Gamma Tilit Oy' },
      { account: 1763, debit_cents: 3060, vat_code: 221, vat_percent: 25.5, description: 'Korttimaksu saajalle Gamma Tilit Oy' },
      { account: 1910, credit_cents: 15060 },
    ])
    voucher('2026-11-16', 100, 'Pilvipalvelu', 'Delta Software Ltd', [
      { account: 7650, debit_cents: 2000, vat_code: 25, vat_percent: 25.5, description: 'Pilvipalvelu 11/2026' },
      { account: 1763, debit_cents: 510, vat_code: 225, vat_percent: 25.5 },
      { account: 2939, credit_cents: 510, vat_code: 125, vat_percent: 25.5 },
      { account: 1910, credit_cents: 2000 },
    ])
    writeFileSync(process.env.VAT_DEMO_BOOK!, db.export())
    db.close()
  })
})
