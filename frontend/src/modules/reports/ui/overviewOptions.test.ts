import { beforeEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_OVERVIEW,
  loadOverviewOptions,
  OVERVIEW_STORAGE_KEY,
  overviewSeries,
  saveOverviewOptions,
  withIncomeTotal,
  type OverviewLabels,
} from './overviewOptions'

const labels: OverviewLabels = {
  turnover: 'Turnover',
  otherIncome: 'Other',
  income: 'Income',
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
    saveOverviewOptions({ otherIncome: true, incomeMode: 'merged', expenses: true })
    expect(loadOverviewOptions()).toEqual({ otherIncome: true, incomeMode: 'merged', expenses: true })
    localStorage.setItem(OVERVIEW_STORAGE_KEY, JSON.stringify({ otherIncome: 'yes', incomeMode: 'side', expenses: true }))
    expect(loadOverviewOptions()).toEqual({ ...DEFAULT_OVERVIEW, expenses: true })
    localStorage.setItem(OVERVIEW_STORAGE_KEY, '{broken')
    expect(loadOverviewOptions()).toEqual(DEFAULT_OVERVIEW)
  })

  it('stacks other income on the turnover bar, or merges both into one bar', () => {
    const stacked = overviewSeries({ otherIncome: true, incomeMode: 'stacked', expenses: false }, labels, false)
    expect(stacked.map((s) => [s.key, s.stack])).toEqual([
      ['turnover_cents', 'income'],
      ['other_income_cents', 'income'],
      ['profit_cents', undefined],
    ])
    const merged = overviewSeries({ otherIncome: true, incomeMode: 'merged', expenses: true }, labels, false)
    expect(merged.map((s) => s.key)).toEqual(['income_cents', 'expense_cents', 'profit_cents'])
  })

  it('adds the expenses bar after the income', () => {
    const series = overviewSeries({ ...DEFAULT_OVERVIEW, expenses: true }, labels, false)
    expect(series.map((s) => s.key)).toEqual(['turnover_cents', 'expense_cents', 'profit_cents'])
  })

  it('sums turnover and other income for the merged bar', () => {
    expect(
      withIncomeTotal({
        key: '2031-04',
        turnover_cents: 41000,
        other_income_cents: -1500,
        expense_cents: 30000,
        profit_cents: 9500,
        tax_paid_cents: 0,
      }).income_cents,
    ).toBe(39500)
  })
})
