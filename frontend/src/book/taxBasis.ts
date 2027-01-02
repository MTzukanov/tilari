/**
 * Shared income-tax estimate: typed P&L sums and the Kitsas tax chain, at the corporate tax
 * rate of the tax year in which the fiscal year ends (`corporateTax.ts`: 20 % to 2026, 18 % from 2027).
 * Used by the kernel overview and the period-end tax dialog — not a year-end
 * workflow. Stored `verolaskelma` lives on `Tilikausi.json` (`fiscalPeriod`).
 */
import { asCents } from './cents'
import { corporateTaxCents } from './corporateTax'
import type { TaxCalculation } from './fiscalPeriod'
import type { SqliteDb } from './sqlite'

export type TaxBasis = {
  tulo_cents: number
  taysivahennys_cents: number
  puolivahennys_cents: number
  ennakko_cents: number
}

function typedSum(db: SqliteDb, types: string[], starts: string, ends: string): { d: number; k: number } {
  const placeholders = types.map(() => '?').join(',')
  const row = db.get<{ d: number; k: number }>(
    `SELECT COALESCE(SUM(Vienti.debetsnt), 0) AS d, COALESCE(SUM(Vienti.kreditsnt), 0) AS k
     FROM Vienti
     JOIN Tosite ON Vienti.tosite = Tosite.id
     JOIN Tili ON Vienti.tili = Tili.numero
     WHERE Tosite.tila >= 100 AND Tili.tyyppi IN (${placeholders})
       AND Vienti.pvm >= ? AND Vienti.pvm <= ?`,
    [...types, starts, ends],
  )
  return { d: asCents(row?.d), k: asCents(row?.k) }
}

/** Taxable income, deductible costs and prepaid tax for the tulovero estimate. */
export function computeTaxBasis(db: SqliteDb, starts: string, ends: string): TaxBasis {
  const income = typedSum(db, ['C', 'CL'], starts, ends)
  const full = typedSum(db, ['D', 'DP'], starts, ends)
  const half = typedSum(db, ['DH'], starts, ends)
  const prepaid = typedSum(db, ['DVE'], starts, ends)
  return {
    tulo_cents: income.k - income.d,
    taysivahennys_cents: full.d - full.k,
    puolivahennys_cents: half.d - half.k,
    ennakko_cents: prepaid.d - prepaid.k,
  }
}

/**
 * Kitsas tax chain: tulos → lopullinen tulos → vero → maksamaton. Kitsas's dialog hard-codes
 * 20 %; here the rate is the one of the fiscal year ending on `ends` (18 % from tax year 2027).
 */
export function taxFromBasis(
  basis: TaxBasis,
  ends: string,
  opts: { tappio_cents?: number; vero_cents?: number } = {},
): TaxCalculation {
  const loss = Math.max(0, opts.tappio_cents ?? 0)
  const tulos = basis.tulo_cents - basis.taysivahennys_cents - Math.trunc(basis.puolivahennys_cents / 2)
  const loppuTulos = tulos - loss
  const computed = corporateTaxCents(loppuTulos, ends)
  const vero = opts.vero_cents ?? computed
  return {
    tulo_cents: basis.tulo_cents,
    taysivahennys_cents: basis.taysivahennys_cents,
    puolivahennys_cents: basis.puolivahennys_cents,
    tulos_cents: tulos,
    tappio_cents: loss,
    loppu_tulos_cents: loppuTulos,
    vero_cents: vero,
    ennakko_cents: basis.ennakko_cents,
    jaaveroa_cents: vero - basis.ennakko_cents,
    updated_at: new Date().toISOString(),
  }
}
