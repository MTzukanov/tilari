import { describe, expect, it } from 'vitest'
import { listVoucherTypes } from './browse'
import { loadGoldenDb } from './golden'
import { postVoucher, saveVoucher, seriesForNewVoucher, validatePayload } from './posting'
import type { SqliteDb } from './sqlite'
import { getVoucher, TYPE_PAYROLL } from './vouchers'

/**
 * Payroll vouchers (Kitsas `TositeTyyppi::PALKKA` 500) as Kitsas desktop saves a palkka.fi
 * import: `Tosite.tyyppi` 500, every `Vienti.tyyppi` 0 and `Vienti.json` {"palkkakoodi": ...}.
 * Invented figures only.
 */
const LINES: { tili: number; debit?: number; credit?: number; code: string }[] = [
  { tili: 5000, debit: 321_000, code: 'PA' },
  { tili: 5000, debit: 12_300, code: 'LU' },
  { tili: 2939, credit: 71_100, code: 'EP' },
  { tili: 2920, credit: 23_400, code: 'SV' },
  { tili: 1910, credit: 238_800, code: 'MP' },
]

function insertKitsasDraft(db: SqliteDb, pvm: string, sarja: string | null): number {
  const id = db.run(
    `INSERT INTO Tosite (pvm, tyyppi, tila, tunniste, sarja, otsikko, json) VALUES (?, 500, 50, 0, ?, 'Palkat 3/2025', '{}')`,
    [pvm, sarja],
  ).lastInsertRowid
  LINES.forEach((l, i) => {
    db.run(
      `INSERT INTO Vienti (tosite, rivi, tyyppi, pvm, tili, selite, debetsnt, kreditsnt, json)
       VALUES (?, ?, 0, ?, ?, 'Palkat 3/2025', ?, ?, ?)`,
      [id, i + 1, pvm, l.tili, l.debit ?? null, l.credit ?? null, JSON.stringify({ palkkakoodi: l.code })],
    )
  })
  return id
}

function storedLines(db: SqliteDb, id: number) {
  return db.all<{ id: number; tyyppi: number; json: string }>(
    'SELECT id, tyyppi, json FROM Vienti WHERE tosite = ? ORDER BY rivi',
    [id],
  )
}

function header(db: SqliteDb, id: number) {
  return db.get<{ tyyppi: number; tila: number; tunniste: number; sarja: string | null }>(
    'SELECT tyyppi, tila, tunniste, sarja FROM Tosite WHERE id = ?',
    [id],
  )!
}

describe('payroll vouchers (type 500)', () => {
  it('a Kitsas payroll draft posts as it is: numbered, type, line types and palkkakoodi kept', async () => {
    const db = await loadGoldenDb()
    const id = insertKitsasDraft(db, '2025-03-31', 'K')
    const before = storedLines(db, id)
    postVoucher(db, id)
    // The 2025 K series has number 2 (voucher 9) posted: next is 3.
    expect(header(db, id)).toEqual({ tyyppi: TYPE_PAYROLL, tila: 100, tunniste: 3, sarja: 'K' })
    expect(storedLines(db, id)).toEqual(before)
    expect(before.map((l) => JSON.parse(l.json).palkkakoodi)).toEqual(['PA', 'LU', 'EP', 'SV', 'MP'])
    expect(before.every((l) => l.tyyppi === 0)).toBe(true)
  })

  it('the editor save path (lines with ids) keeps json and line types, also on an edited line', async () => {
    const db = await loadGoldenDb()
    const id = insertKitsasDraft(db, '2025-03-31', null)
    const lineIds = storedLines(db, id).map((l) => l.id)
    const loaded = getVoucher(db, id)!
    const entries = loaded.entries.map((e, i) => ({
      id: e.id,
      entry_type: e.entry_type,
      account: e.account,
      description: i === 0 ? 'Palkat 3/2025 korjattu' : e.description,
      debit_cents: e.debit_cents,
      credit_cents: e.credit_cents,
      json: e.json,
    }))
    saveVoucher(db, { type: 500, date: '2025-03-31', status: 100, title: loaded.title, entries }, id)
    const after = storedLines(db, id)
    expect(after.map((l) => l.id)).toEqual(lineIds)
    expect(after.map((l) => l.tyyppi)).toEqual([0, 0, 0, 0, 0])
    expect(after.map((l) => JSON.parse(l.json))).toEqual(LINES.map((l) => ({ palkkakoodi: l.code })))
    // No series: MAX+1 over the 2025 vouchers without one (none) = 1.
    expect(header(db, id)).toEqual({ tyyppi: 500, tila: 100, tunniste: 1, sarja: null })
  })

  it('an unbalanced payroll voucher is still refused on posting', async () => {
    const db = await loadGoldenDb()
    const id = insertKitsasDraft(db, '2025-03-31', null)
    db.run('UPDATE Vienti SET debetsnt = 1 WHERE tosite = ? AND rivi = 1', [id])
    expect(() => postVoucher(db, id)).toThrow(/eivat tasmaa/)
  })

  it('series of a new payroll voucher like TositeTyyppiModel::sarja', async () => {
    const db = await loadGoldenDb()
    expect(seriesForNewVoucher(db, 500)).toBeNull()
    db.run(`INSERT INTO Asetus (avain, arvo) VALUES ('EriSarjaan', 'ON')`)
    expect(seriesForNewVoucher(db, 500)).toBe('X')
    db.run(`INSERT INTO Asetus (avain, arvo) VALUES ('Tositesarjat', '{"500":"PL"}')`)
    expect(seriesForNewVoucher(db, 500)).toBe('PL')
  })

  it('types still not writable say so in proper Finnish', () => {
    expect(() => validatePayload({ type: 700, date: '2025-03-31', entries: [] })).toThrow(
      'Tositetyyppiä 700 ei voi kirjata tässä versiossa',
    )
  })

  it('the browse filter sees every type in the book', async () => {
    const db = await loadGoldenDb()
    expect(listVoucherTypes(db)).toEqual([100, 200, 9010])
    insertKitsasDraft(db, '2025-03-31', null)
    expect(listVoucherTypes(db)).toEqual([100, 200, 500, 9010])
  })
})
