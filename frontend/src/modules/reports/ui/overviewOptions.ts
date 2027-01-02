import type { BarSeries } from '../../../shared/BarChart'

/** How other income sits beside liikevaihto: a segment on top of the liikevaihto bar, or its own bar beside it. */
export type IncomeMode = 'stacked' | 'separate'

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

/**
 * A stored mode; `merged` (one bar for all income, offered before 2027-01-02 and replaced by
 * `separate` on the owner's wish) becomes `separate`, the other not-stacked choice.
 */
function storedIncomeMode(value: unknown): IncomeMode {
  if (value === 'stacked' || value === 'separate') return value
  if (value === 'merged') return 'separate'
  return DEFAULT_OVERVIEW.incomeMode
}

export function loadOverviewOptions(): OverviewOptions {
  try {
    const raw = localStorage.getItem(OVERVIEW_STORAGE_KEY)
    const stored = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
    return {
      otherIncome: typeof stored.otherIncome === 'boolean' ? stored.otherIncome : DEFAULT_OVERVIEW.otherIncome,
      incomeMode: storedIncomeMode(stored.incomeMode),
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

/** The figures of a summary point the charts draw. */
export type OverviewBarKey =
  | 'turnover_cents'
  | 'other_income_cents'
  | 'expense_cents'
  | 'profit_cents'
  | 'tax_paid_cents'

export type OverviewBarPoint = { key: string } & Record<OverviewBarKey, number>

export type OverviewLabels = {
  turnover: string
  otherIncome: string
  expenses: string
  profit: string
  taxPaid: string
}

/**
 * The bars for the chosen options, in drawing order: income (liikevaihto alone, liikevaihto with other
 * income on top, or other income as its own bar beside it), then the expenses, the profit and, on the
 * years, the tax.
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
  } else {
    const stack = options.incomeMode === 'stacked' ? 'income' : undefined
    out.push(
      { key: 'turnover_cents', className: 'overview-bar-turnover', swatch: 'turnover', label: labels.turnover, stack },
      { key: 'other_income_cents', className: 'overview-bar-other', swatch: 'other', label: labels.otherIncome, stack },
    )
  }
  if (options.expenses) {
    out.push({ key: 'expense_cents', className: 'overview-bar-expense', swatch: 'expense', label: labels.expenses })
  }
  out.push({ key: 'profit_cents', className: 'overview-bar-profit', swatch: 'profit', label: labels.profit })
  if (withTax) out.push({ key: 'tax_paid_cents', className: 'overview-bar-tax', swatch: 'tax', label: labels.taxPaid })
  return out
}
