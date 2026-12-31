import { describe, expect, it } from 'vitest'
import { browseFilterTypes, creatableVoucherTypes, defaultEditorTab, hasBookTab, voucherTypeDef } from './catalog'

describe('voucher catalog', () => {
  it('gives browse and editor the same icon and kind class', () => {
    const meno = voucherTypeDef(100)
    expect(meno.icon).toBe('expense')
    expect(meno.kindClass).toBe('kind-expense')
    expect(meno.layout).toBe('expense')
    expect(voucherTypeDef(200).icon).toBe('income')
    expect(voucherTypeDef(300).layout).toBe('transfer')
    expect(voucherTypeDef(400).layout).toBe('statement')
    expect(voucherTypeDef(800).layout).toBe('attachment')
  })

  it('lists user-creatable types once', () => {
    const codes = creatableVoucherTypes().map((d) => d.type)
    expect(codes).toEqual([100, 200, 300, 0, 400, 800])
  })

  it('picks the first editor tab from layout', () => {
    expect(hasBookTab(100)).toBe(true)
    expect(hasBookTab(0)).toBe(false)
    expect(defaultEditorTab(100)).toBe('book')
    expect(defaultEditorTab(0)).toBe('entries')
    expect(defaultEditorTab(800)).toBe('attachments')
  })

  it('browse filter: everyday types, then the other types found in the book', () => {
    const base = [100, 200, 300, 400, 800, 0, 9100, 9920]
    expect(browseFilterTypes().map((d) => d.type)).toEqual(base)
    // 500 Palkka and 700 Muistio in catalog order, an unknown code last; no duplicates.
    expect(browseFilterTypes([4242, 700, 100, 500, 9010]).map((d) => d.type)).toEqual([
      ...base,
      500,
      700,
      9010,
      4242,
    ])
    expect(voucherTypeDef(500).icon).toBe('payroll')
  })
})
