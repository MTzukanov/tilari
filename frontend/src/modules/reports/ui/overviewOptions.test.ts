import { beforeEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_OVERVIEW,
  loadOverviewOptions,
  OVERVIEW_STORAGE_KEY,
  overviewSeries,
  saveOverviewOptions,
  type OverviewLabels,
} from './overviewOptions'

const labels: OverviewLabels = {
  turnover: 'Turnover',
  otherIncome: 'Other',
  expenses: 'Expenses',
  profit: 'Profit',
  taxPaid: 'Tax',
}

describe('overview options', () => {
  beforeEach(() => localStorage.clear())

  it('defaults to the report as it was: turnover and profit only', () => {
    expect(loadOverviewOptions()).toEqual(DEFAULT_OVERVIEW)
    expect(overviewSeries(DEFAULT_OVERVIEW, labels, false).map((s) => s.key)).toEqual(['turnover_cents', 'profit_cents'])
    expect(overviewSeries(DEFAULT_OVERVIEW, labels, true).map((s) => s.key)).toEqual([
      'turnover_cents',
      'profit_cents',
      'tax_paid_cents',
    ])
  })

  it('remembers the choices and ignores stored values of the wrong kind', () => {
    saveOverviewOptions({ otherIncome: true, incomeMode: 'separate', expenses: true })
    expect(loadOverviewOptions()).toEqual({ otherIncome: true, incomeMode: 'separate', expenses: true })
    // The earlier "merged" mode (one income bar) is now the separate one.
    localStorage.setItem(OVERVIEW_STORAGE_KEY, JSON.stringify({ otherIncome: true, incomeMode: 'merged', expenses: false }))
    expect(loadOverviewOptions()).toEqual({ otherIncome: true, incomeMode: 'separate', expenses: false })
    localStorage.setItem(OVERVIEW_STORAGE_KEY, JSON.stringify({ otherIncome: 'yes', incomeMode: 'side', expenses: true }))
    expect(loadOverviewOptions()).toEqual({ ...DEFAULT_OVERVIEW, expenses: true })
    localStorage.setItem(OVERVIEW_STORAGE_KEY, '{broken')
    expect(loadOverviewOptions()).toEqual(DEFAULT_OVERVIEW)
  })

  it('stacks other income on the turnover bar, or draws it as its own bar beside it', () => {
    const stacked = overviewSeries({ otherIncome: true, incomeMode: 'stacked', expenses: false }, labels, false)
    expect(stacked.map((s) => [s.key, s.stack])).toEqual([
      ['turnover_cents', 'income'],
      ['other_income_cents', 'income'],
      ['profit_cents', undefined],
    ])
    const separate = overviewSeries({ otherIncome: true, incomeMode: 'separate', expenses: true }, labels, false)
    expect(separate.map((s) => [s.key, s.stack])).toEqual([
      ['turnover_cents', undefined],
      ['other_income_cents', undefined],
      ['expense_cents', undefined],
      ['profit_cents', undefined],
    ])
  })

  it('adds the expenses bar after the income', () => {
    const series = overviewSeries({ ...DEFAULT_OVERVIEW, expenses: true }, labels, false)
    expect(series.map((s) => s.key)).toEqual(['turnover_cents', 'expense_cents', 'profit_cents'])
  })
})
