/**
 * `testdb/tilari-demo.kitsas`: the invented consulting company of the home-page screenshots
 * (`buildDemoBook`). Rebuild after changing the builder: `npm run build:testdb:demo`. Without that,
 * these tests check the committed file still opens as described.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { computeOverview } from '../modules/company/domain/overview'
import { computeOverview as computeSummary } from '../overview'
import { SqliteDb } from '../sqlite'
import { buildDemoBook } from './demoBook'

const FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../testdb/tilari-demo.kitsas')

const sum = (db: SqliteDb, where: string, params: (string | number)[] = []) =>
  Number(
    db.get<{ s: number }>(
      `SELECT COALESCE(SUM(COALESCE(debetsnt,0) - COALESCE(kreditsnt,0)), 0) AS s FROM Vienti WHERE ${where}`,
      params,
    )!.s,
  )

describe('demo book', () => {
  it.runIf(process.env.TILARI_WRITE_TESTDB === '1')('is rebuilt from the builder', async () => {
    const db = await buildDemoBook()
    writeFileSync(FILE, db.export())
  })

  it('balances, numbers by date, keeps the bank positive and settles each VAT quarter it paid', async () => {
    const db = await SqliteDb.fromBytes(readFileSync(FILE))
    expect(sum(db, '1 = 1')).toBe(0)
    const unbalanced = db.all<{ tosite: number }>(
      'SELECT tosite FROM Vienti GROUP BY tosite HAVING SUM(COALESCE(debetsnt,0)) != SUM(COALESCE(kreditsnt,0))',
    )
    expect(unbalanced).toEqual([])
    const outOfOrder = db.all<{ id: number }>(
      `SELECT a.id FROM Tosite a JOIN Tosite b ON substr(a.pvm, 1, 4) = substr(b.pvm, 1, 4)
       WHERE a.tunniste < b.tunniste AND a.pvm > b.pvm`,
    )
    expect(outOfOrder).toEqual([])
    const bankLow = db.get<{ low: number }>(
      `SELECT MIN(running) AS low FROM (SELECT SUM(COALESCE(debetsnt,0) - COALESCE(kreditsnt,0)) OVER (ORDER BY pvm, id) AS running
       FROM Vienti WHERE tili = 1910)`,
    )!.low
    expect(bankLow).toBeGreaterThan(0)
    // Up to Q3 2026 every quarter's VAT is paid: what is left is the last quarter's.
    expect(sum(db, "tili IN (2939, 1763) AND pvm <= '2026-09-30' AND alvkoodi > 100") + sum(db, "tili IN (2939, 1763) AND alvkoodi = 0")).toBe(0)
  })

  it('shows two closed years with their documents and the 2026 dividend report still to file', async () => {
    const db = await SqliteDb.fromBytes(readFileSync(FILE))
    const sales2025 = -sum(db, "tili = 3000 AND pvm BETWEEN '2025-01-01' AND '2025-12-31'")
    expect(sales2025).toBeGreaterThan(90_000_00)
    const overview = computeOverview(db, { today: '2026-12-14' })
    const json = JSON.stringify(overview)
    expect(json).toContain('2025-12-31')
    expect(json).toContain('dividend_annual_report')
  })

  it('has other income beside the turnover for the summary report', async () => {
    const db = await SqliteDb.fromBytes(readFileSync(FILE))
    const summary = computeSummary(db, '2025-12-31')
    expect(summary.other_income_cents).toBeGreaterThan(2_400_00)
    expect(summary.months.filter((m) => m.other_income_cents > 0).map((m) => m.key)).toEqual([
      '2025-03',
      '2025-06',
      '2025-09',
      '2025-12',
    ])
    expect(summary.turnover_cents + summary.other_income_cents - summary.expense_cents).toBe(summary.profit_cents)
  })
})
