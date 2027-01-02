import { describe, expect, it } from 'vitest'
import { corporateTaxCents, corporateTaxPercent, corporateTaxRate } from './corporateTax'
import { buildTaxHtml } from './modules/periodEnd/domain/yearEndBook'
import { taxFromBasis } from './taxBasis'

describe('corporate tax rate', () => {
  it('is 20 % up to tax year 2026 and 18 % from 2027', () => {
    expect(corporateTaxPercent('2025-12-31')).toBe(20)
    expect(corporateTaxPercent('2026-12-31')).toBe(20)
    expect(corporateTaxPercent('2027-01-31')).toBe(18)
    expect(corporateTaxPercent('2030-06-30')).toBe(18)
    expect(corporateTaxRate('2026-12-31')).toBe(0.2)
    expect(corporateTaxRate('2027-12-31')).toBe(0.18)
  })

  it('follows the end of a fiscal year that straddles the change', () => {
    // 1.7.2026 - 30.6.2027 ends in tax year 2027; 1.2.2026 - 31.1.2027 too.
    expect(corporateTaxPercent('2027-06-30')).toBe(18)
    expect(corporateTaxPercent('2027-01-31')).toBe(18)
    // 1.7.2025 - 30.6.2026 ends in 2026.
    expect(corporateTaxPercent('2026-06-30')).toBe(20)
  })

  it('accepts a Date', () => {
    expect(corporateTaxPercent(new Date(2026, 11, 31))).toBe(20)
    expect(corporateTaxPercent(new Date(2027, 0, 1))).toBe(18)
  })

  it('computes whole cents, nothing on a loss', () => {
    expect(corporateTaxCents(123_457, '2026-12-31')).toBe(24_691)
    expect(corporateTaxCents(123_457, '2027-12-31')).toBe(22_222)
    expect(corporateTaxCents(0, '2027-12-31')).toBe(0)
    expect(corporateTaxCents(-50_000, '2027-12-31')).toBe(0)
  })

  it('names the rate in the stored tax calculation', () => {
    const basis = { tulo_cents: 500_000, taysivahennys_cents: 100_000, puolivahennys_cents: 0, ennakko_cents: 0 }
    const html = buildTaxHtml(taxFromBasis(basis, '2027-12-31'), 'Esimerkki Oy', '2027-12-31')
    expect(html).toContain('verokanta 18 %')
    expect(html).toContain('720,00')
    expect(buildTaxHtml(taxFromBasis(basis, '2026-12-31'), 'Esimerkki Oy', '2026-12-31')).toContain(
      'verokanta 20 %',
    )
  })
})
