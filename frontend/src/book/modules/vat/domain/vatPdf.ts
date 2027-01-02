/**
 * The VAT return's report as the PDF Kitsas keeps on the voucher (`alv.pdf`, role `alv`,
 * `kitsas/alv/alvlaskelma.cpp` AlvLaskelma::tallenna). Kitsas's viewer shows PDFs and images,
 * not HTML, so this is what both programs open from the voucher.
 *
 * PLACEHOLDER LAYOUT: title, company, period, due date, the boxes and the payable total. The
 * final content is being designed; replace the body of `vatPdfPages` and keep the signature of
 * `buildVatPdf` (createVatReturn calls it). The on-screen preview is `buildVatHtml`.
 */
import { A4, textPdf, type PdfText } from '../../../../shared/textPdf'
import type { VatSummary } from './vat'
import { VAT_BOX_TITLES } from './vatLabels'

export type VatPdfOptions = { practice?: boolean }

const LEFT = 50
const RIGHT = A4.width - 50
const TOP = A4.height - 56
const BOTTOM = 64
const FOOTER_Y = 36
const SIZE = 10
const LEAD = 15
const BOX_X = LEFT
const NAME_X = LEFT + 40

/** 1 234,56 with a no-break space for thousands and a real minus (the PDF writer folds both). */
function eur(cents: number): string {
  const abs = Math.abs(cents)
  const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')
  return `${cents < 0 ? '−' : ''}${whole},${String(abs % 100).padStart(2, '0')}\u00a0€`
}

function fiDate(iso: string): string {
  const [y, m, d] = iso.split('-')
  return y && m && d ? `${Number(d)}.${Number(m)}.${y}` : iso
}

function title(summary: VatSummary): string {
  return `Arvonlisäverolaskelma ${fiDate(summary.start_date)} - ${fiDate(summary.end_date)}`
}

/** The report's pages, each with its footer. */
export function vatPdfPages(summary: VatSummary, companyName: string, opts: VatPdfOptions = {}): PdfText[][] {
  const pages: PdfText[][] = [[]]
  let y = TOP
  const put = (item: PdfText) => pages[pages.length - 1].push(item)
  const room = (height: number) => {
    if (y - height < BOTTOM) {
      pages.push([])
      y = TOP
    }
  }
  const line = (items: Omit<PdfText, 'y'>[], lead = LEAD) => {
    room(lead)
    for (const item of items) put({ ...item, y })
    y -= lead
  }

  line([{ x: LEFT, text: 'ARVONLISÄVEROLASKELMA', size: 16, bold: true }], 24)
  line([{ x: LEFT, text: companyName + (opts.practice ? ' - HARJOITUS' : ''), size: 11, bold: true }])
  line([{ x: LEFT, text: `Verokausi ${fiDate(summary.start_date)} - ${fiDate(summary.end_date)}`, size: SIZE }])
  line([{ x: LEFT, text: `Eräpäivä ${fiDate(summary.due_date)}`, size: SIZE }])
  if (summary.cash_basis) line([{ x: LEFT, text: 'Maksuperusteinen arvonlisävero', size: SIZE }])
  y -= 12

  line([
    { x: BOX_X, text: 'Kohta', size: 9, bold: true },
    { x: NAME_X, text: 'Selite', size: 9, bold: true },
    { x: RIGHT, text: 'Euroa', size: 9, bold: true, align: 'right' },
  ])
  const boxes = Object.keys(VAT_BOX_TITLES)
    .map(Number)
    .sort((a, b) => a - b)
    .filter((n) => summary.boxes[String(n)])
  if (!boxes.length) line([{ x: NAME_X, text: 'Ei ilmoitettavia määriä', size: SIZE }])
  for (const n of boxes) {
    line([
      { x: BOX_X, text: String(n), size: SIZE },
      { x: NAME_X, text: VAT_BOX_TITLES[n], size: SIZE },
      { x: RIGHT, text: eur(summary.boxes[String(n)]), size: SIZE, align: 'right' },
    ])
  }
  y -= 8
  line([
    {
      x: LEFT,
      text: summary.vat_payable_cents < 0 ? 'Palautukseen oikeuttava vero' : 'Maksettava vero',
      size: 11,
      bold: true,
    },
    { x: RIGHT, text: eur(Math.abs(summary.vat_payable_cents)), size: 11, bold: true, align: 'right' },
  ])

  const footer = `${companyName} - ${title(summary)}`
  return pages.map((items, i) => [
    ...items,
    { x: LEFT, y: FOOTER_Y, text: footer, size: 8 },
    { x: RIGHT, y: FOOTER_Y, text: `${i + 1} / ${pages.length}`, size: 8, align: 'right' as const },
  ])
}

/** The `alv.pdf` attachment's bytes. */
export function buildVatPdf(summary: VatSummary, companyName: string, opts: VatPdfOptions = {}): Uint8Array {
  return textPdf(vatPdfPages(summary, companyName, opts), title(summary))
}
