import { describe, expect, it } from 'vitest'
import { textPdf, textWidth, wrapText } from './textPdf'

const latin1 = (bytes: Uint8Array) => String.fromCharCode(...bytes)

describe('textPdf', () => {
  it('writes a valid single-page PDF whose xref points at each object', () => {
    const pdf = latin1(textPdf([[{ x: 56, y: 780, text: 'Hello (world)', bold: true }]], 'Kirje'))
    expect(pdf.startsWith('%PDF-1.4\n')).toBe(true)
    expect(pdf.trimEnd().endsWith('%%EOF')).toBe(true)
    const xref = Number(pdf.match(/startxref\n(\d+)/)![1])
    expect(pdf.slice(xref, xref + 4)).toBe('xref')
    const offsets = [...pdf.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]))
    offsets.forEach((offset, i) => expect(pdf.slice(offset).startsWith(`${i + 1} 0 obj`)).toBe(true))
    expect(pdf).toContain('/F2 10 Tf 56 780 Td (Hello \\(world\\)) Tj')
    expect(pdf).toContain('/Title (Kirje)')
  })

  it('encodes Finnish letters, the euro sign and number spaces in WinAnsi', () => {
    const pdf = latin1(textPdf([[{ x: 0, y: 0, text: 'Vesimaksu 1 200,00 € äö −5' }]]))
    // ä = \344, ö = \366, € = \200, narrow and no-break spaces = \240, minus = '-'.
    expect(pdf).toContain('(Vesimaksu 1\\240200,00\\240\\200 \\344\\366 -5)')
  })

  it('measures with Helvetica widths and wraps at spaces', () => {
    expect(textWidth('0000', 10)).toBeCloseTo(22.24)
    expect(textWidth('ä', 10)).toBe(textWidth('a', 10))
    expect(wrapText('yksi kaksi kolme neljä', textWidth('yksi kaksi', 10), 10)).toEqual(['yksi kaksi', 'kolme', 'neljä'])
  })

  it('measures bold with Helvetica-Bold widths', () => {
    expect(textWidth('0000', 10, true)).toBeCloseTo(22.24)
    expect(textWidth('ab', 10, true)).toBeCloseTo(11.67)
    expect(textWidth('·', 10)).toBeCloseTo(2.78)
  })

  it('draws grey text, lines and filled boxes; plain text stays as before', () => {
    const pdf = latin1(
      textPdf([
        [
          { rect: [50, 700, 100, 40], gray: 0.95 },
          { line: [50, 690, 545, 690], width: 0.4, gray: 0.8 },
          { x: 60, y: 710, text: 'Harmaa', gray: 0.43 },
          { x: 60, y: 720, text: 'Musta' },
        ],
      ]),
    )
    expect(pdf).toContain('q 0.95 g 50 700 100 40 re f Q')
    expect(pdf).toContain('q 0.8 G 0.4 w 50 690 m 545 690 l S Q')
    expect(pdf).toContain('q 0.43 g BT /F1 10 Tf 60 710 Td (Harmaa) Tj ET Q')
    expect(pdf).toMatch(/\nBT \/F1 10 Tf 60 720 Td \(Musta\) Tj ET\n/)
  })
})
