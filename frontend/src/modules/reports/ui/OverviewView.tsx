import { useEffect, useRef, useState } from 'react'
import { fetchOverview, type OverviewResponse, type Period } from '../../../api'
import { getBcp47, useI18n } from '../../../i18n'
import { BarChart } from '../../../shared/BarChart'
import { formatCents } from '../../../shared/money'
import { PeriodNav } from '../../../shared/PeriodNav'
import { usePeriodNav } from '../../../shared/usePeriodNav'
import {
  loadOverviewOptions,
  overviewSeries,
  saveOverviewOptions,
  withIncomeTotal,
  type OverviewLabels,
  type OverviewOptions,
} from './overviewOptions'

function monthLabel(key: string, locale: string): string {
  const [y, m] = key.split('-').map(Number)
  return new Intl.DateTimeFormat(locale, { month: 'short' }).format(new Date(y, m - 1, 1))
}

export function OverviewView({
  periods,
  period,
  onPeriodEnd,
  onBack,
}: {
  periods: Period[]
  period: Period | null
  onPeriodEnd: (ends: string) => void
  onBack: () => void
}) {
  const { t } = useI18n()
  const last = periods.at(-1)
  const seed = period ?? last ?? null
  const initialRef = useRef<{ starts: string; ends: string } | null>(
    seed ? { starts: seed.starts, ends: seed.ends } : null,
  )
  if (!initialRef.current && seed) {
    initialRef.current = { starts: seed.starts, ends: seed.ends }
  }
  const nav = usePeriodNav(
    periods,
    initialRef.current?.starts ?? '',
    initialRef.current?.ends ?? '',
  )
  const [data, setData] = useState<OverviewResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (nav.end_date) onPeriodEnd(nav.end_date)
  }, [nav.end_date, onPeriodEnd])

  useEffect(() => {
    if (!nav.end_date) return
    let cancelled = false
    setLoading(true)
    setError(null)
    void fetchOverview(nav.end_date)
      .then((res) => {
        if (!cancelled) setData(res)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [nav.end_date])

  const [options, setOptionsState] = useState<OverviewOptions>(loadOverviewOptions)
  const setOptions = (next: OverviewOptions) => {
    setOptionsState(next)
    saveOverviewOptions(next)
  }

  const chartLocale = getBcp47()
  const labels: OverviewLabels = {
    turnover: t('reports.overviewTurnover'),
    otherIncome: t('reports.overviewOtherIncome'),
    income: t('reports.overviewIncomeTotal'),
    expenses: t('reports.overviewExpenses'),
    profit: t('reports.overviewProfit'),
    taxPaid: t('reports.overviewTaxPaid'),
  }
  const monthSeries = overviewSeries(options, labels, false)
  const yearSeries = overviewSeries(options, labels, true)
  // A stacked segment's hover text also names the bar's total.
  const tooltip = (
    point: { turnover_cents: number; other_income_cents: number } | undefined,
    label: string,
    value: number,
    stacked: boolean,
  ) =>
    stacked && point
      ? `${label}: ${formatCents(value)} (${labels.income}: ${formatCents(point.turnover_cents + point.other_income_cents)})`
      : `${label}: ${formatCents(value)}`
  const legend = (series: typeof yearSeries) => (
    <div className="overview-legend" aria-hidden="true">
      {series.map((s) => (
        <span key={s.key}>
          <i className={`overview-swatch ${s.swatch}`} />
          {s.label}
        </span>
      ))}
    </div>
  )

  return (
    <div className="overview">
      <button type="button" className="nav-link muted" onClick={onBack}>
        {t('up.reportsHub')}
      </button>
      <PeriodNav
        radioName="overview-nav-mode"
        mode={nav.mode}
        start_date={nav.start_date}
        end_date={nav.end_date}
        canPrev={nav.canPrev}
        canNext={nav.canNext}
        periods={periods}
        sticky
        onSelectMode={nav.selectMode}
        onSelectRange={nav.selectRange}
        onPrev={nav.goPrev}
        onNext={nav.goNext}
      />
      <div className="overview-head">
        <h2>{t('reports.overviewTitle')}</h2>
        <p className="muted">{t('reports.overviewLead')}</p>
      </div>

      {loading ? <p className="muted">{t('app.loading')}</p> : null}
      {error ? <p className="error">{error}</p> : null}

      {data ? (
        <>
          <div className="overview-kpis">
            {options.otherIncome && options.incomeMode === 'merged' ? (
              <div className="overview-kpi">
                <span className="overview-kpi-label">{t('reports.overviewIncomeTotal')}</span>
                <strong>{formatCents(data.turnover_cents + data.other_income_cents)}</strong>
                <span className="muted">
                  {t('reports.overviewIncomeParts', {
                    turnover: formatCents(data.turnover_cents),
                    other: formatCents(data.other_income_cents),
                  })}
                </span>
              </div>
            ) : (
              <div className="overview-kpi">
                <span className="overview-kpi-label">{t('reports.overviewTurnover')}</span>
                <strong>{formatCents(data.turnover_cents)}</strong>
                <span className="muted">
                  {data.period.starts} – {data.period.ends}
                </span>
              </div>
            )}
            {options.otherIncome && options.incomeMode === 'stacked' ? (
              <div className="overview-kpi">
                <span className="overview-kpi-label">{t('reports.overviewOtherIncome')}</span>
                <strong className={data.other_income_cents < 0 ? 'neg' : undefined}>
                  {formatCents(data.other_income_cents)}
                </strong>
                <span className="muted">{t('reports.overviewOtherIncomeHint')}</span>
              </div>
            ) : null}
            {options.expenses ? (
              <div className="overview-kpi">
                <span className="overview-kpi-label">{t('reports.overviewExpenses')}</span>
                <strong>{formatCents(data.expense_cents)}</strong>
                <span className="muted">{t('reports.overviewExpensesHint')}</span>
              </div>
            ) : null}
            <div className="overview-kpi">
              <span className="overview-kpi-label">{t('reports.overviewProfit')}</span>
              <strong className={data.profit_cents < 0 ? 'neg' : undefined}>
                {formatCents(data.profit_cents)}
              </strong>
              <span className="muted">
                {data.period.starts} – {data.period.ends}
              </span>
            </div>
            <div className="overview-kpi">
              <span className="overview-kpi-label">
                {data.tax_booked ? t('reports.overviewTaxEstimateBooked') : t('reports.overviewTaxEstimate')}
              </span>
              <strong className={data.tax_unpaid_cents != null && data.tax_unpaid_cents < 0 ? 'neg' : undefined}>
                {data.tax_estimate_cents == null ? '—' : formatCents(data.tax_estimate_cents)}
              </strong>
              <span className="muted">
                {data.tax_unpaid_cents == null
                  ? t('reports.overviewTaxEstimateHint')
                  : t('reports.overviewTaxUnpaid', { amount: formatCents(data.tax_unpaid_cents) })}
              </span>
            </div>
          </div>

          <OverviewChecks options={options} onOptions={setOptions} />

          <section className="overview-panel">
            <h3>{t('reports.overviewMonths')}</h3>
            {legend(monthSeries)}
            <BarChart
              points={data.months.map(withIncomeTotal)}
              series={monthSeries}
              labelFor={(key) => monthLabel(key, chartLocale)}
              locale={chartLocale}
              tooltip={(key, s, value) =>
                tooltip(data.months.find((m) => m.key === key), s.label, value, Boolean(s.stack))
              }
            />
          </section>

          <section className="overview-panel">
            <h3>{t('reports.overviewYears')}</h3>
            {legend(yearSeries)}
            <BarChart
              points={data.years.map(withIncomeTotal)}
              series={yearSeries}
              labelFor={(key) => key}
              locale={chartLocale}
              tooltip={(key, s, value) =>
                tooltip(data.years.find((y) => y.key === key), s.label, value, Boolean(s.stack))
              }
            />
          </section>
        </>
      ) : null}
    </div>
  )
}

/** The summary's chart options: other income (stacked or as one bar) and the expenses; remembered in this browser. */
export function OverviewChecks({
  options,
  onOptions,
}: {
  options: OverviewOptions
  onOptions: (options: OverviewOptions) => void
}) {
  const { t } = useI18n()
  return (
    <div className="overview-options">
      <label className="allocation-check">
        <input
          type="checkbox"
          checked={options.otherIncome}
          onChange={() => onOptions({ ...options, otherIncome: !options.otherIncome })}
        />
        {t('reports.overviewShowOtherIncome')}
      </label>
      <div
        className={`nav-mode overview-income-mode${options.otherIncome ? '' : ' is-disabled'}`}
        role="radiogroup"
        aria-label={t('reports.overviewIncomeMode')}
      >
        {(['stacked', 'merged'] as const).map((mode) => (
          <label key={mode} className={`nav-radio ${options.incomeMode === mode ? 'is-active' : ''}`}>
            <input
              type="radio"
              name="overview-income-mode"
              checked={options.incomeMode === mode}
              disabled={!options.otherIncome}
              onChange={() => onOptions({ ...options, incomeMode: mode })}
            />
            {t(mode === 'stacked' ? 'reports.overviewStacked' : 'reports.overviewMerged')}
          </label>
        ))}
      </div>
      <label className="allocation-check">
        <input
          type="checkbox"
          checked={options.expenses}
          onChange={() => onOptions({ ...options, expenses: !options.expenses })}
        />
        {t('reports.overviewShowExpenses')}
      </label>
    </div>
  )
}
