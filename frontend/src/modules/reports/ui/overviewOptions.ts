import type { BarSeries } from '../../../shared/BarChart'

/** How other income sits beside liikevaihto: its own segment on the same bar, or one bar for all income. */
export type IncomeMode = 'stacked' | 'merged'

/** The summary report's chart choices, remembered in this browser across visits and books. */
export type OverviewOptions = {
  /** Other income (liiketoiminnan muut tuotot, rahoitustuotot) besides liikevaihto. */
  otherIncome: boolean
  incomeMode: IncomeMode
  /** A bar for the expenses beside the income. */
  expenses: boolean
}

export const OVERVIEW_STORAGE_KEY = 'tilari.reports.overviewChart'

/** The report as it was before the options: liikevaihto and profit only. */
export const DEFAULT_OVERVIEW: OverviewOptions = { otherIncome: false, incomeMode: 'stacked', expenses: false }

export function loadOverviewOptions(): OverviewOptions {
  try {
    const raw = localStorage.getItem(OVERVIEW_STORAGE_KEY)
    const stored = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
    return {
      otherIncome: typeof stored.otherIncome === 'boolean' ? stored.otherIncome : DEFAULT_OVERVIEW.otherIncome,
      incomeMode: stored.incomeMode === 'merged' || stored.incomeMode === 'stacked' ? stored.incomeMode : DEFAULT_OVERVIEW.incomeMode,
      expenses: typeof stored.expenses === 'boolean' ? stored.expenses : DEFAULT_OVERVIEW.expenses,
    }
  } catch {
    return { ...DEFAULT_OVERVIEW }
  }
}

export function saveOverviewOptions(options: OverviewOptions): void {
  try {
    localStorage.setItem(OVERVIEW_STORAGE_KEY, JSON.stringify(options))
  } catch {
    // Private window or blocked storage: the choice lasts until the page closes.
  }
}

/** A summary point as the charts draw it: the fetched figures plus all income together. */
export type OverviewBarKey =
  | 'turnover_cents'
  | 'other_income_cents'
  | 'income_cents'
  | 'expense_cents'
  | 'profit_cents'
  | 'tax_paid_cents'

export type OverviewBarPoint = { key: string } & Record<OverviewBarKey, number>

export function withIncomeTotal(p: {
  key: string
  turnover_cents: number
  other_income_cents: number
  expense_cents: number
  profit_cents: number
  tax_paid_cents: number
}): OverviewBarPoint {
  return {
    key: p.key,
    turnover_cents: p.turnover_cents,
    other_income_cents: p.other_income_cents,
    income_cents: p.turnover_cents + p.other_income_cents,
    expense_cents: p.expense_cents,
    profit_cents: p.profit_cents,
    tax_paid_cents: p.tax_paid_cents,
  }
}

export type OverviewLabels = {
  turnover: string
  otherIncome: string
  income: string
  expenses: string
  profit: string
  taxPaid: string
}

/**
 * The bars for the chosen options, in drawing order: income (liikevaihto alone, liikevaihto with other
 * income on top, or all income as one bar), then the expenses, the profit and, on the years, the tax.
 * `swatch` is the legend's class for the same colour.
 */
export function overviewSeries(
  options: OverviewOptions,
  labels: OverviewLabels,
  withTax: boolean,
): (BarSeries<OverviewBarKey> & { swatch: string })[] {
  const out: (BarSeries<OverviewBarKey> & { swatch: string })[] = []
  if (!options.otherIncome) {
    out.push({ key: 'turnover_cents', className: 'overview-bar-turnover', swatch: 'turnover', label: labels.turnover })
  } else if (options.incomeMode === 'merged') {
    out.push({ key: 'income_cents', className: 'overview-bar-income', swatch: 'income', label: labels.income })
  } else {
    out.push(
      { key: 'turnover_cents', className: 'overview-bar-turnover', swatch: 'turnover', label: labels.turnover, stack: 'income' },
      { key: 'other_income_cents', className: 'overview-bar-other', swatch: 'other', label: labels.otherIncome, stack: 'income' },
    )
  }
  if (options.expenses) {
    out.push({ key: 'expense_cents', className: 'overview-bar-expense', swatch: 'expense', label: labels.expenses })
  }
  out.push({ key: 'profit_cents', className: 'overview-bar-profit', swatch: 'profit', label: labels.profit })
  if (withTax) out.push({ key: 'tax_paid_cents', className: 'overview-bar-tax', swatch: 'tax', label: labels.taxPaid })
  return out
}
