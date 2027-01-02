import { describe, expect, it } from 'vitest'
import { PNL_2024, PNL_2024_SALES, PNL_2025, PNL_2025_SALES } from './expected'
import { loadGoldenDb } from './golden'
import { computeOverview } from './overview'

describe('computeOverview', () => {
  it('sums turnover and profit by month and year on the golden book', async () => {
    const db = await loadGoldenDb()
    try {
      const overview = computeOverview(db, '2024-12-31')
      expect(overview.period).toEqual({ starts: '2024-01-01', ends: '2024-12-31' })
      expect(overview.turnover_cents).toBe(PNL_2024_SALES)
      expect(overview.profit_cents).toBe(PNL_2024)
      expect(typeof overview.tax_estimate_cents).toBe('number')
      expect(typeof overview.tax_unpaid_cents).toBe('number')
      expect(overview.tax_rate_percent).toBe(20)
      expect(overview.tax_booked).toBe(false)
      expect(overview.months).toHaveLength(12)
      expect(overview.months.find((m) => m.key === '2024-03')).toEqual({
        key: '2024-03',
        turnover_cents: 20000,
        other_income_cents: 0,
        expense_cents: 5000,
        profit_cents: 15000,
        tax_paid_cents: 0,
      })
      expect(overview.years).toEqual([
        {
          key: '2024',
          turnover_cents: PNL_2024_SALES,
          other_income_cents: 0,
          expense_cents: PNL_2024_SALES - PNL_2024,
          profit_cents: PNL_2024,
          tax_paid_cents: 0,
        },
        {
          key: '2025',
          turnover_cents: PNL_2025_SALES,
          other_income_cents: 0,
          expense_cents: PNL_2025_SALES - PNL_2025,
          profit_cents: PNL_2025,
          tax_paid_cents: 0,
        },
      ])
    } finally {
      db.close()
    }
  })
})

describe('overview years', () => {
  it('two fiscal years ending in the same calendar year get distinct keys', async () => {
    const db = await loadGoldenDb()
    db.run('DELETE FROM Tilikausi')
    db.run(`INSERT INTO Tilikausi (alkaa, loppuu, json) VALUES ('2024-01-01', '2024-06-30', '{}')`)
    db.run(`INSERT INTO Tilikausi (alkaa, loppuu, json) VALUES ('2024-07-01', '2024-12-31', '{}')`)
    db.run(`INSERT INTO Tilikausi (alkaa, loppuu, json) VALUES ('2025-01-01', '2025-12-31', '{}')`)
    const keys = computeOverview(db, '2025-06-30').years.map((y) => y.key)
    expect(keys).toEqual(['6/2024', '12/2024', '2025'])
  })
})

describe('overview other income and expenses', () => {
  it('splits income by account type: CL* is turnover, other C* other income, the rest expenses', async () => {
    const db = await loadGoldenDb()
    try {
      // Invented accounts: other operating income (C), tax-free income (CZ), a financial expense (D).
      db.run(`INSERT INTO Tili (numero, tyyppi, json) VALUES (3900, 'C', '{"nimi":{"fi":"Muut tuotot"}}')`)
      db.run(`INSERT INTO Tili (numero, tyyppi, json) VALUES (9150, 'CZ', '{"nimi":{"fi":"Osingot"}}')`)
      db.run(`INSERT INTO Tili (numero, tyyppi, json) VALUES (9400, 'D', '{"nimi":{"fi":"Korkokulut"}}')`)
      const post = (pvm: string, tili: number, debit: number, credit: number) => {
        const id = db.run(
          `INSERT INTO Tosite (pvm, tyyppi, tila, tunniste, otsikko, json) VALUES (?, 0, 100, 900, 'x', '{}')`,
          [pvm],
        ).lastInsertRowid
        db.run(`INSERT INTO Vienti (rivi, tosite, tili, debetsnt, kreditsnt, pvm) VALUES (1, ?, ?, ?, ?, ?)`, [
          id, tili, debit || null, credit || null, pvm,
        ])
        db.run(`INSERT INTO Vienti (rivi, tosite, tili, debetsnt, kreditsnt, pvm) VALUES (2, ?, 1910, ?, ?, ?)`, [
          id, credit || null, debit || null, pvm,
        ])
      }
      post('2024-03-15', 3900, 0, 1234)
      post('2024-03-20', 9150, 0, 700)
      post('2024-03-20', 9150, 100, 0) // a correction lowers it
      post('2024-03-25', 9400, 250, 0)
      const overview = computeOverview(db, '2024-12-31')
      expect(overview.months.find((m) => m.key === '2024-03')).toEqual({
        key: '2024-03',
        turnover_cents: 20000,
        other_income_cents: 1234 + 700 - 100,
        expense_cents: 5000 + 250,
        profit_cents: 15000 + 1234 + 600 - 250,
        tax_paid_cents: 0,
      })
      expect(overview.turnover_cents).toBe(PNL_2024_SALES)
      expect(overview.other_income_cents).toBe(1834)
      expect(overview.expense_cents).toBe(PNL_2024_SALES - PNL_2024 + 250)
      for (const p of [...overview.months, ...overview.years]) {
        expect(p.turnover_cents + p.other_income_cents - p.expense_cents).toBe(p.profit_cents)
      }
      expect(overview.years[0]).toMatchObject({ key: '2024', other_income_cents: 1834 })
    } finally {
      db.close()
    }
  })
})
