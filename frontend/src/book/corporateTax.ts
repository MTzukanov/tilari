/**
 * Finnish corporate income tax rate (yhteisöveroprosentti, TVL 124 §).
 *
 * 20 % up to tax year 2026, 18 % from tax year 2027. A company's tax year is the calendar year
 * in which its fiscal year ends (TVL 4 §, EVL 4 §), so the rate follows the fiscal year's
 * END date: a fiscal year 1.7.2026 - 30.6.2027 is taxed wholly at 18 %, a year ending
 * 31.12.2026 wholly at 20 %. There is no split by days.
 *
 * Kitsas's own "Tuloverojen kirjaus" dialog hard-codes 20 % (`tulos / 5`); Tilari uses the
 * rate of the tax year instead, and the amount stays editable in both.
 */

/** First tax year taxed at 18 %. */
export const CORPORATE_TAX_18_FROM_YEAR = 2027

function taxYear(fiscalYearEnd: string | Date): number {
  if (fiscalYearEnd instanceof Date) return fiscalYearEnd.getFullYear()
  const year = Number(fiscalYearEnd.slice(0, 4))
  if (!Number.isInteger(year)) throw new Error(`Not an ISO date: ${fiscalYearEnd}`)
  return year
}

/** Rate in whole percent (20 or 18) for the fiscal year ending on `fiscalYearEnd`. */
export function corporateTaxPercent(fiscalYearEnd: string | Date): number {
  return taxYear(fiscalYearEnd) >= CORPORATE_TAX_18_FROM_YEAR ? 18 : 20
}

/** Rate as a fraction (0.20 or 0.18) for the fiscal year ending on `fiscalYearEnd`. */
export function corporateTaxRate(fiscalYearEnd: string | Date): number {
  return corporateTaxPercent(fiscalYearEnd) / 100
}

/**
 * Tax in cents on `taxable_cents` for the fiscal year ending on `fiscalYearEnd`; nothing on a
 * loss. Integer arithmetic, cents dropped (as Tilari's 20 % chain always did).
 */
export function corporateTaxCents(taxable_cents: number, fiscalYearEnd: string | Date): number {
  if (taxable_cents <= 0) return 0
  return Math.trunc((taxable_cents * corporateTaxPercent(fiscalYearEnd)) / 100)
}
