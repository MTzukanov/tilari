/**
 * The VAT return's report as the PDF Kitsas keeps on the voucher (`alv.pdf`, role `alv`,
 * `kitsas/alv/alvlaskelma.cpp` AlvLaskelma::tallenna). Kitsas's viewer shows PDFs and images,
 * not HTML, so this is what both programs open from the voucher.
 *
 * Layout approved by the owner (2027-01-02): header, a grey summary box (payable, due date,
 * voucher, the calculation), then 1 what to enter in OmaVero, 2 where the figures come from (one
 * row per transaction), 3 the return's entry, 4 what to book when the tax is paid, 5 (cash basis)
 * what moves to later periods. Data: `vatReport.ts`. The on-screen preview is `buildVatHtml`.
 */
import { A4, textPdf, textWidth, wrapText, type PdfItem, type PdfText } from '../../../../shared/textPdf'
import { formatRate, type VatReport, type VatReportGroup, type VatReportRow } from './vatReport'

const L = 51
const R = A4.width - 51
const W = R - L
const TOP = A4.height - 45
const BOTTOM = 58
const FOOTER_Y = 30
const GREY = 0.43
const RULE = 0.78
const BOX = 0.95

const MONTHS = [
  'Tammikuu', 'Helmikuu', 'Maaliskuu', 'Huhtikuu', 'Toukokuu', 'Kesäkuu',
  'Heinäkuu', 'Elokuu', 'Syyskuu', 'Lokakuu', 'Marraskuu', 'Joulukuu',
]

/** 1 629,22 (no-break space for thousands, real minus). */
export function eur(cents: number): string {
  const abs = Math.abs(cents)
  const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')
  return `${cents < 0 ? '−' : ''}${whole},${String(abs % 100).padStart(2, '0')}`
}

function parts(iso: string): [number, number, number] {
  const [y, m, d] = iso.split('-').map(Number)
  return [y, m, d]
}

export function fiDate(iso: string): string {
  const [y, m, d] = parts(iso)
  return `${d}.${m}.${y}`
}

function lastDay(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

/** "1.11.–30.11.2026"; `compact` gives "1.–30.11.2026" inside one month. */
export function rangeText(start: string, end: string, compact = false): string {
  const [y1, m1, d1] = parts(start)
  const [y2, m2, d2] = parts(end)
  if (y1 !== y2) return `${fiDate(start)}–${fiDate(end)}`
  if (compact && m1 === m2) return `${d1}.–${d2}.${m2}.${y2}`
  return `${d1}.${m1}.–${d2}.${m2}.${y2}`
}

/** "Marraskuu 2026", "1. neljännes 2026", "Vuosi 2026", or '' for another span. */
export function periodName(start: string, end: string): string {
  const [y1, m1, d1] = parts(start)
  const [y2, m2, d2] = parts(end)
  if (y1 !== y2 || d1 !== 1 || d2 !== lastDay(y2, m2)) return ''
  if (m1 === m2) return `${MONTHS[m1 - 1]} ${y1}`
  if (m2 - m1 === 2 && (m1 - 1) % 3 === 0) return `${(m1 + 2) / 3}. neljännes ${y1}`
  if (m1 === 1 && m2 === 12) return `Vuosi ${y1}`
  return ''
}

/** Box labels in OmaVero's wording. */
function boxLabel(box: number, end: string): string {
  const rate1 = end < '2024-09-01' ? '24 %' : '25,5 %'
  const rate2 = end < '2026-01-01' ? '14 %' : '13,5 %'
  const labels: Record<number, string> = {
    301: `Vero kotimaan myynnistä verokannoittain – ${rate1}`,
    302: `Vero kotimaan myynnistä verokannoittain – ${rate2}`,
    303: 'Vero kotimaan myynnistä verokannoittain – 10 %',
    304: 'Vero tavaroiden maahantuonneista EU:n ulkopuolelta',
    305: 'Vero tavaraostoista muista EU-maista',
    306: 'Vero palveluostoista muista EU-maista',
    307: 'Verokauden vähennettävä vero',
    308: 'Maksettava vero',
    309: 'Nollaverokannan alainen liikevaihto',
    310: 'Tavaroiden maahantuonnit EU:n ulkopuolelta',
    311: 'Tavaroiden myynnit muihin EU-maihin',
    312: 'Palveluiden myynnit muihin EU-maihin',
    313: 'Tavaraostot muista EU-maista',
    314: 'Palveluostot muista EU-maista',
    318: 'Vero rakentamispalveluiden ja metalliromun ostoista',
    319: 'Rakentamispalveluiden ja metalliromun myynnit',
    320: 'Rakentamispalveluiden ja metalliromun ostot',
  }
  return labels[box] ?? `Kohta ${box}`
}

/** Tax boxes first, then the deduction, the value boxes, and the payable last (as in OmaVero). */
const BOX_ORDER = [301, 302, 303, 304, 305, 306, 318, 307, 309, 310, 311, 312, 313, 314, 319, 320]

function refs(report: VatReport, keys: (key: string) => boolean): string[] {
  return report.groups.filter((g) => keys(g.key)).map((g) => g.letter)
}

function refText(letters: string[]): string {
  if (!letters.length) return ''
  return letters.length === 1 ? ` (kohta ${letters[0]})` : ` (kohdat ${letters.join(', ')})`
}

/** The short "what this figure is" texts of section 1. */
export function boxExplanation(report: VatReport, box: number): string {
  const rateRefs = (rates: number[]) =>
    refs(report, (k) => k.startsWith('sales:') && rates.includes(Number(k.slice(6)) / 100))
  const sales = (rates: number[], extra: string[] = []) => {
    const own = rateRefs(rates)
    const outside = box === 301 ? refs(report, (k) => k === 'non_eu_services') : []
    if (outside.length && own.length) return `Myyntien vero (${own.join(', ')}) + EU:n ulkopuolisten palveluostojen vero (${outside.join(', ')}).`
    if (outside.length) return `EU:n ulkopuolisten palveluostojen vero${refText(outside)}.`
    return `Myyntien vero${refText([...own, ...extra])}.`
  }
  switch (box) {
    case 301:
      return sales([25.5, 24])
    case 302:
      return sales([14, 13.5])
    case 303:
      return sales([10])
    case 304:
      return `Maahantuonnin vero${refText(refs(report, (k) => k === 'imports'))}.`
    case 305:
      return `EU-yrityksen laskusta itse laskettu vero${refText(refs(report, (k) => k === 'eu_goods'))}.`
    case 306:
      return `EU-yrityksen laskusta itse laskettu vero${refText(refs(report, (k) => k === 'eu_services'))}.`
    case 318:
      return `Ostajana itse laskettu vero${refText(refs(report, (k) => k === 'construction_purchases'))}.`
    case 307: {
      const parts = report.groups
        .filter((g) => g.deduction_cents)
        .map((g) => ({ g, name: g.kind === 'purchase' ? 'Ostojen vero' : deductionName(g.key) }))
      if (parts.length === 1) return `${parts[0].name}${refText([parts[0].g.letter])}.`
      if (!parts.length) return 'Ostojen vero.'
      return `${parts.map((p) => `${p.name} ${eur(p.g.deduction_cents)} (${p.g.letter})`).join(' + ')}.`
    }
    case 309:
      return `Myynnit ilman veroa, verokanta 0 %${refText(refs(report, (k) => k === 'zero_sales'))}.`
    case 310:
      return `Maahantuotujen tavaroiden arvo${refText(refs(report, (k) => k === 'imports'))}.`
    case 311:
      return `EU-yrityksille myydyt tavarat, ei veroa${refText(refs(report, (k) => k === 'eu_goods_sales'))}.`
    case 312:
      return `EU-yrityksille myydyt palvelut, ei veroa${refText(refs(report, (k) => k === 'eu_service_sales'))}.`
    case 313:
      return 'EU-tavaraostojen veroton arvo; ei vaikuta maksettavaan.'
    case 314:
      return 'EU-ostojen veroton arvo; ei vaikuta maksettavaan.'
    case 319:
      return `Myynnit, joista ostaja maksaa veron${refText(refs(report, (k) => k === 'construction_sales'))}.`
    case 320:
      return 'Rakentamispalveluostojen veroton arvo; ei vaikuta maksettavaan.'
    default:
      return ''
  }
}

function deductionName(key: string): string {
  if (key === 'eu_services' || key === 'eu_goods') return 'EU-ostojen vero'
  if (key === 'non_eu_services') return 'EU:n ulkopuolisten ostojen vero'
  if (key === 'imports') return 'Maahantuonnin vero'
  if (key === 'construction_purchases') return 'Rakentamispalveluostojen vero'
  return 'Vähennettävä vero'
}

/** Summary-box calculation: label, operator and amount; zero lines left out (not the total). */
export function calculationLines(report: VatReport): { op: string; label: string; cents: number; total?: boolean }[] {
  const b = (n: number) => report.boxes[String(n)] || 0
  const lines = [
    { label: 'Vero myynnistä', cents: b(301) + b(302) + b(303) },
    { label: 'Vero EU-palveluostoista', cents: b(306) },
    { label: 'Vero EU-tavaraostoista', cents: b(305) },
    { label: 'Vero maahantuonneista', cents: b(304) },
    { label: 'Vero rakentamispalveluostoista', cents: b(318) },
  ].filter((l) => l.cents)
  const out = lines.map((l, i) => ({ op: i ? '+' : '', ...l }))
  if (b(307)) out.push({ op: out.length ? '–' : '', label: 'Vähennettävä vero', cents: b(307) })
  out.push({
    op: '=',
    label: report.payable_cents < 0 ? 'Palautettava' : 'Maksettava',
    cents: report.payable_cents,
    total: true,
  } as { op: string; label: string; cents: number; total?: boolean })
  return out
}

/** Text flowing down A4 pages; `need` starts a new page unless `height` points still fit. */
function flow() {
  const pages: PdfItem[][] = [[]]
  let y = TOP
  return {
    pages,
    get y() {
      return y
    },
    set y(v: number) {
      y = v
    },
    put(item: PdfItem) {
      pages[pages.length - 1].push(item)
    },
    need(height: number) {
      if (y - height < BOTTOM) {
        pages.push([])
        y = TOP
      }
    },
    rule(x1 = L, x2 = R, gray = RULE, width = 0.5) {
      pages[pages.length - 1].push({ line: [x1, y, x2, y], gray, width })
    },
  }
}

type Flow = ReturnType<typeof flow>

const H2 = { size: 11.5, before: 14, sub: 8.5 }

function h2Height(sub: string, first: boolean): number {
  return (first ? H2.before : 9) + 20 + (sub ? 12 : 0)
}

function h2(out: Flow, n: string, title: string, sub = '') {
  out.y -= n.length > 1 ? 9 : H2.before
  out.y -= 12
  out.put({ x: L, y: out.y, text: `${n}  ${title}`, size: H2.size, bold: true })
  out.y -= 4
  if (sub) {
    out.y -= 11
    out.put({ x: L, y: out.y, text: sub, size: H2.sub, gray: GREY })
    out.y -= 1
  }
  out.y -= 4
}

/** Column header row (grey bold small) with a rule under it. */
function header(out: Flow, cols: { x: number; text: string; align?: 'left' | 'right' }[]) {
  out.y -= 11
  for (const c of cols) out.put({ x: c.x, y: out.y, text: c.text, size: 8, bold: true, gray: GREY, align: c.align })
  out.y -= 4
  out.rule()
}
const HEADER_H = 15

// Section 2 columns.
const C_DATE = L
const C_DOC = L + 54
const C_WHO = L + 91
const C_A1 = R - 124
const C_A2 = R - 62
const C_A3 = R
const WHO_W = C_A1 - 62 - C_WHO + 4

function rowLines(row: VatReportRow) {
  const who = wrapText(row.who, WHO_W, 8.5)
  const what = row.what ? wrapText(row.what, WHO_W, 7.5) : []
  return { who, what, height: 4 + who.length * 11 + what.length * 9.5 + 5 }
}

function groupColumns(g: VatReportGroup): [string, string, string] {
  if (g.kind === 'reverse') return ['Ostohinta', g.rate ? `Vero ${formatRate(g.rate)} %` : 'Vero', '']
  if (g.kind === 'untaxed') return ['Myyntihinta', '', '']
  return ['Veroton', 'Vero', 'Yhteensä']
}

function groupAmounts(g: VatReportGroup, net: number, tax: number, gross: number | null): [string, string, string] {
  if (g.kind === 'untaxed') return [eur(net), '', '']
  return [eur(net), eur(tax), gross == null ? '' : eur(gross)]
}

/** Height a sub-table needs before it may start on this page: heading, columns, first row(s). */
function groupStartHeight(g: VatReportGroup, first = false): number {
  const rows = g.rows.slice(0, 2).map((r) => rowLines(r).height)
  const body = g.rows.length === 1 ? rows[0] + 16 : rows[0] + (rows[1] ?? 0)
  return h2Height(g.subtitle, first) + HEADER_H + body
}

function group(out: Flow, g: VatReportGroup) {
  out.need(groupStartHeight(g))
  h2(out, g.letter, g.title, g.subtitle)
  const [a1, a2, a3] = groupColumns(g)
  const columns = () =>
    header(out, [
      { x: C_DATE, text: 'Pvm' },
      { x: C_DOC, text: 'Tosite' },
      { x: C_WHO, text: 'Kenelle / mitä' },
      { x: C_A1, text: a1, align: 'right' },
      { x: C_A2, text: a2, align: 'right' },
      { x: C_A3, text: a3, align: 'right' },
    ])
  columns()
  g.rows.forEach((row, i) => {
    const lines = rowLines(row)
    // The last row keeps the total with it; a table going on to a new page repeats its heading.
    const height = lines.height + (i === g.rows.length - 1 ? 16 : 0)
    if (out.y - height < BOTTOM) {
      out.need(Infinity)
      out.y -= 11
      out.put({ x: L, y: out.y, text: `${g.letter}  ${g.title} (jatkuu)`, size: 9, bold: true, gray: GREY })
      out.y -= 2
      columns()
    }
    let y = out.y - 4 - 8
    const top = y
    out.put({ x: C_DATE, y, text: fiDate(row.date), size: 8.5 })
    out.put({ x: C_DOC, y, text: row.voucher, size: 8.5 })
    for (const line of lines.who) {
      out.put({ x: C_WHO, y, text: line, size: 8.5 })
      y -= 11
    }
    y += 11 - 9.5
    for (const line of lines.what) {
      out.put({ x: C_WHO, y, text: line, size: 7.5, gray: GREY })
      y -= 9.5
    }
    const [v1, v2, v3] = groupAmounts(g, row.net_cents, row.tax_cents, row.gross_cents)
    if (v1) out.put({ x: C_A1, y: top, text: v1, size: 8.5, align: 'right' })
    if (v2) out.put({ x: C_A2, y: top, text: v2, size: 8.5, align: 'right' })
    if (v3) out.put({ x: C_A3, y: top, text: v3, size: 8.5, align: 'right' })
    out.y -= lines.height
    out.rule()
  })
  out.y -= 12
  out.put({ x: L, y: out.y, text: 'Yhteensä', size: 8.5, bold: true })
  const [t1, t2, t3] = groupAmounts(g, g.net_cents, g.tax_cents, g.gross_cents)
  if (t1) out.put({ x: C_A1, y: out.y, text: t1, size: 8.5, bold: true, align: 'right' })
  if (t2) out.put({ x: C_A2, y: out.y, text: t2, size: 8.5, bold: true, align: 'right' })
  if (t3) out.put({ x: C_A3, y: out.y, text: t3, size: 8.5, bold: true, align: 'right' })
  out.y -= 4
}

function titleLine(report: VatReport): string {
  return `Arvonlisäveroilmoitus ${rangeText(report.start_date, report.end_date)}`
}

function summaryBox(out: Flow, report: VatReport) {
  const calc = calculationLines(report)
  const height = Math.max(88, 22 + calc.length * 15.6 + 12)
  const top = out.y
  out.put({ rect: [L, top - height, W, height], gray: BOX })
  const x = L + 14
  const refund = report.payable_cents < 0
  out.put({ x, y: top - 20, text: refund ? 'Palautettava vero' : 'Maksettava vero', size: 9, gray: GREY })
  out.put({ x, y: top - 45, text: `${eur(Math.abs(report.payable_cents))} €`, size: 22, bold: true })
  out.put({
    x,
    y: top - 61,
    text: refund ? `Palautus tulee OmaVerosta` : `Eräpäivä ${fiDate(report.due_date)} – maksetaan OmaVerossa`,
    size: 9,
    bold: true,
  })
  out.put({ x, y: top - 74, text: `Kirjattu tositteelle ${report.voucher} (${fiDate(report.voucher_date)})`, size: 8.5, gray: GREY })

  const cx = R - 235
  const amountX = R - 14
  let y = top - 20
  for (const line of calc) {
    if (line.total) {
      out.put({ line: [cx, y + 9.5, amountX, y + 9.5], gray: 0, width: 0.6 })
      y -= 3
    }
    const size = line.total ? 9.5 : 9
    if (line.op) out.put({ x: cx, y, text: line.op, size, bold: line.total })
    out.put({ x: cx + 17, y, text: line.label, size, bold: line.total })
    out.put({ x: amountX, y, text: eur(line.cents), size, bold: line.total, align: 'right' })
    y -= 15.6
  }
  out.y = top - height
}

function omaVeroSection(out: Flow, report: VatReport) {
  const sub = `Muut kentät 0 €.${report.cash_basis ? ` Maksuperuste: mukana ${rangeText(report.start_date, report.end_date, true)} maksetut.` : ''}`
  const rows = BOX_ORDER.filter((n) => report.boxes[String(n)]).map((n) => ({
    box: n,
    label: boxLabel(n, report.end_date),
    cents: report.boxes[String(n)],
    text: boxExplanation(report, n),
    bold: false,
  }))
  rows.push({
    box: 308,
    label: report.payable_cents < 0 ? 'Palautukseen oikeuttava vero' : boxLabel(308, report.end_date),
    cents: report.payable_cents,
    text: 'OmaVero laskee tämän – tarkista, että täsmää.',
    bold: true,
  })
  const c1 = 232
  const c2 = 62
  const ex = L + c1 + c2 + 11
  const exW = R - ex
  const measured = rows.map((r) => {
    const label = wrapText(r.label, c1 - 6, 9, r.bold)
    const text = wrapText(r.text, exW, 8)
    return { ...r, labelLines: label, textLines: text, height: Math.max(label.length * 12.5, text.length * 10.5) + 8 }
  })
  out.need(h2Height(sub, true) + HEADER_H + measured[0].height)
  h2(out, '1', 'Ilmoita OmaVerossa', sub)
  header(out, [
    { x: L, text: 'OmaVeron kenttä' },
    { x: L + c1 + c2, text: '€', align: 'right' },
    { x: ex, text: 'Mitä luku tarkoittaa' },
  ])
  for (const r of measured) {
    out.need(r.height)
    const top = out.y - 4 - 9
    r.labelLines.forEach((line, i) => out.put({ x: L, y: top - i * 12.5, text: line, size: 9, bold: r.bold }))
    out.put({ x: L + c1 + c2, y: top, text: eur(r.cents), size: 9, bold: r.bold, align: 'right' })
    r.textLines.forEach((line, i) => out.put({ x: ex, y: top - 0.5 - i * 10.5, text: line, size: 8, gray: GREY }))
    out.y -= r.height
    out.rule()
  }
  out.y -= 11
  out.put({ x: L, y: out.y, text: `Kenttäkoodit: ${measured.map((r) => r.box).join(', ')}.`, size: 7.5, gray: GREY })
}

function postingText(report: VatReport, role: string, description: string): string {
  const b = (n: number) => report.boxes[String(n)] || 0
  const sales = b(301) + b(302) + b(303) !== 0
  const eu = b(304) + b(305) + b(306) + b(318) !== 0
  switch (role) {
    case 'tax':
      return sales && eu ? 'Myynnin ja EU-ostojen vero' : eu ? 'EU-ostojen vero' : 'Myynnin vero'
    case 'deduction':
      return 'Vähennettävä vero'
    case 'payable':
      return 'Maksettava OmaVeroon'
    case 'refund':
      return 'Palautus OmaVerosta'
    default:
      return description
  }
}

function postingSection(out: Flow, report: VatReport) {
  const c1 = 176
  const dx = L + c1 + 68
  const kx = dx + 68
  const tx = kx + 11
  const rows = report.posting.map((p) => {
    const text = wrapText(postingText(report, p.role, p.description), R - tx, 8)
    const account = wrapText(`${p.account} ${p.name}`.trim(), c1 - 6, 8.5)
    return { p, text, account, height: Math.max(text.length * 10.5, account.length * 11) + 8 }
  })
  out.need(h2Height('', true) + HEADER_H + (rows[0]?.height ?? 0))
  h2(out, '3', `Kirjaus, tosite ${report.voucher}`)
  header(out, [
    { x: L, text: 'Tili' },
    { x: dx, text: 'Debet', align: 'right' },
    { x: kx, text: 'Kredit', align: 'right' },
    { x: tx, text: 'Mitä tapahtuu' },
  ])
  for (const r of rows) {
    out.need(r.height)
    const top = out.y - 4 - 8.5
    r.account.forEach((line, i) => out.put({ x: L, y: top - i * 11, text: line, size: 8.5 }))
    if (r.p.debit_cents) out.put({ x: dx, y: top, text: eur(r.p.debit_cents), size: 8.5, align: 'right' })
    if (r.p.credit_cents) out.put({ x: kx, y: top, text: eur(r.p.credit_cents), size: 8.5, align: 'right' })
    r.text.forEach((line, i) => out.put({ x: tx, y: top - i * 10.5, text: line, size: 8, gray: GREY }))
    out.y -= r.height
    out.rule()
  }
  for (const left of report.leftovers) {
    const text = `Huom: ${left.account} ${left.name} on kirjauksen jälkeen ${eur(left.cents)} €.`
    for (const line of wrapText(text, W, 8.5, true)) {
      out.need(14)
      out.y -= 13
      out.put({ x: L, y: out.y, text: line, size: 8.5, bold: true })
    }
  }
}

/** What to book when the tax is paid (or the refund arrives), in one or two lines. */
export function paymentLines(report: VatReport): string[] {
  const s = report.settlement
  if (!s) return []
  const account = `${s.account} ${s.name}`.trim()
  if (report.payable_cents >= 0) {
    const ref = report.tax_reference ? ` ${report.tax_reference}` : ''
    return [
      `Kun maksat OmaVerossa: kirjaa Debet ${account} ${eur(s.cents)} € / Kredit pankkitili.`,
      `Maksa oma-aloitteisten verojen viitenumerolla${ref}.`,
    ]
  }
  return [`Kun palautus tulee tilille: kirjaa Debet pankkitili / Kredit ${account} ${eur(s.cents)} €.`]
}

function paymentSection(out: Flow, report: VatReport, n: string) {
  const lines = paymentLines(report).flatMap((text) => wrapText(text, W, 9))
  out.need(h2Height('', true) + lines.length * 13)
  h2(out, n, 'Maksu')
  for (const line of lines) {
    out.y -= 12
    out.put({ x: L, y: out.y, text: line, size: 9 })
  }
}

function openTable(out: Flow, items: VatReportOpen[], title: string) {
  out.need(HEADER_H + 16 + (title ? 14 : 0))
  if (title) {
    out.y -= 13
    out.put({ x: L, y: out.y, text: title, size: 9, bold: true })
  }
  header(out, [
    { x: L, text: 'Pvm' },
    { x: L + 54, text: 'Tosite' },
    { x: L + 91, text: 'Kumppani' },
    { x: R, text: 'Vero', align: 'right' },
  ])
  for (const item of items) {
    out.need(16)
    out.y -= 12
    out.put({ x: L, y: out.y, text: fiDate(item.date), size: 8.5 })
    out.put({ x: L + 54, y: out.y, text: item.voucher, size: 8.5 })
    out.put({ x: L + 91, y: out.y, text: item.partner, size: 8.5 })
    out.put({ x: R, y: out.y, text: eur(item.tax_cents), size: 8.5, align: 'right' })
    out.y -= 4
    out.rule()
  }
}

type VatReportOpen = NonNullable<VatReport['open_sales']>[number]

function carrySection(out: Flow, report: VatReport, n: string) {
  const sales = report.open_sales ?? []
  const purchases = report.open_purchases ?? []
  const sub = 'Myyntilaskun vero ilmoitetaan, kun asiakas maksaa.'
  out.need(h2Height(sub, true) + (sales.length ? HEADER_H + 16 : 14))
  h2(out, n, 'Siirtyy seuraaville kausille', sub)
  if (sales.length) openTable(out, sales, '')
  else {
    out.y -= 12
    out.put({ x: L, y: out.y, text: `Maksamattomia ALV-myyntilaskuja ${fiDate(report.end_date)}: ei.`, size: 9 })
  }
  if (purchases.length) {
    out.y -= 4
    openTable(out, purchases, 'Maksamattomat ALV-ostolaskut – vero vähennetään, kun lasku maksetaan')
  }
}

/** The report's pages, each with its footer. */
export function vatPdfPages(report: VatReport): PdfItem[][] {
  const out = flow()
  // Header
  const range = rangeText(report.start_date, report.end_date)
  const name = periodName(report.start_date, report.end_date)
  out.y -= 12
  out.put({ x: L, y: out.y, text: report.company, size: 12, bold: true })
  out.put({ x: R, y: out.y, text: 'ARVONLISÄVEROILMOITUS', size: 12, bold: true, align: 'right' })
  out.y -= 14
  const idLine = [report.business_id ? `Y-tunnus ${report.business_id}` : '', report.practice ? 'HARJOITUS' : '']
    .filter(Boolean)
    .join('  ·  ')
  if (idLine) out.put({ x: L, y: out.y, text: idLine, size: 8.5, gray: GREY, bold: report.practice && !report.business_id })
  out.put({ x: R, y: out.y, text: name ? `${name}  ·  ${range}` : range, size: 8.5, gray: GREY, align: 'right' })
  out.y -= 10
  out.rule(L, R, 0, 0.8)
  out.y -= 12

  summaryBox(out, report)
  omaVeroSection(out, report)

  if (report.groups.length) {
    out.need(h2Height('', true) + groupStartHeight(report.groups[0]))
    h2(out, '2', 'Mistä luvut tulevat')
    for (const g of report.groups) group(out, g)
  }
  postingSection(out, report)
  let next = 4
  if (report.settlement) paymentSection(out, report, String(next++))
  if (report.cash_basis) carrySection(out, report, String(next++))

  const footer = `${report.company} · ${titleLine(report)} · tosite ${report.voucher} · laadittu Tilarissa ${fiDate(report.made)}`
  const footerText = fit(footer, W - 50, 7.5)
  return out.pages.map((items, i) => [
    ...items,
    { x: L, y: FOOTER_Y, text: footerText, size: 7.5, gray: GREY },
    { x: R, y: FOOTER_Y, text: `Sivu ${i + 1}/${out.pages.length}`, size: 7.5, gray: GREY, align: 'right' } as PdfText,
  ])
}

/** `text` cut with an ellipsis to `width` points. */
function fit(text: string, width: number, size: number): string {
  if (textWidth(text, size) <= width) return text
  let cut = text
  while (cut.length > 1 && textWidth(`${cut}…`, size) > width) cut = cut.slice(0, -1)
  return `${cut.trimEnd()}…`
}

/** The `alv.pdf` attachment's bytes. */
export function buildVatPdf(report: VatReport): Uint8Array {
  return textPdf(vatPdfPages(report), `${report.company} - ${titleLine(report)}`)
}
