import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { openBook, propertiesLoansBook } from '../helpers'

/**
 * Screenshots for the home pages in site/ (`npm run screenshots:site`), from invented books only:
 * `testdb/tilari-demo.kitsas` (a consulting company: summary, company cycle, tax return, balance
 * sheet) and `testdb/tilari-properties-loans.kitsas` (rental objects). Writes
 * site/img/{name}-{lang}.jpg; the sv and de pages use the English set.
 */
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const outDir = process.env.TILARI_SHOT_DIR ?? path.join(repoRoot, 'site', 'img')
const demoBook = path.join(repoRoot, 'testdb', 'tilari-demo.kitsas')
/** The closed year the shots show. */
const YEAR_ENDS = '2025-12-31'

/** Labels the script clicks, per UI language. */
const ui = {
  fi: { language: 'Suomi', properties: 'Vuokrakohteet', company: 'Yhtiö', reports: 'Raportit', summary: 'Yhteenveto', balance: 'Tase ja tulos', forecast: 'Ennuste', taxData: 'Veroilmoituksen tiedot (6B)' },
  en: { language: 'English', properties: 'Rental objects', company: 'Company', reports: 'Reports', summary: 'Overview', balance: 'Balance sheet and P&L', forecast: 'Forecast', taxData: 'Tax return data (6B)' },
} as const

type Lang = keyof typeof ui

async function shot(page: Page, name: string, lang: Lang) {
  await page.waitForTimeout(1200)
  await page.screenshot({ path: path.join(outDir, `${name}-${lang}.jpg`), type: 'jpeg', quality: 82 })
}

async function toTop(page: Page) {
  await page.evaluate(() => {
    window.scrollTo(0, 0)
    for (const el of document.querySelectorAll('*')) if (el.scrollTop > 0) el.scrollTop = 0
  })
}

/** Opens a side-nav page, scrolled to the top. */
async function nav(page: Page, label: string) {
  await page.locator('nav a', { hasText: label }).first().click()
  await page.waitForTimeout(1500)
  await toTop(page)
}

/** Picks the financial year ending `ends` in the report's period picker. */
async function pickYear(page: Page, ends: string) {
  const picker = page.locator('select').filter({ has: page.locator(`option[value$="/${ends}"]`) }).first()
  const value = await picker.evaluate((el, end) => [...(el as HTMLSelectElement).options].find((o) => o.value.endsWith(`/${end}`))!.value, ends)
  await picker.selectOption(value)
  await page.waitForTimeout(1000)
}

async function setLanguage(page: Page, lang: Lang) {
  if (lang === 'fi') return
  await page.goto('/#/settings')
  await page.getByLabel('Kieli').selectOption({ label: ui[lang].language })
  await expect(page.locator('nav a', { hasText: ui[lang].company }).first()).toBeVisible()
}

for (const lang of Object.keys(ui) as Lang[]) {
  test(`demo company screenshots (${lang})`, async ({ page }) => {
    mkdirSync(outDir, { recursive: true })
    const l = ui[lang]
    await openBook(page, demoBook, 'Esimerkki Konsultointi Oy')
    await setLanguage(page, lang)

    await nav(page, l.reports)
    await page.getByText(l.summary, { exact: true }).first().click()
    await pickYear(page, YEAR_ENDS)
    await shot(page, 'summary', lang)

    await nav(page, l.reports)
    await page.getByText(l.balance, { exact: true }).first().click()
    await pickYear(page, YEAR_ENDS)
    await toTop(page)
    await shot(page, 'balance', lang)

    await nav(page, l.company)
    await shot(page, 'company', lang)

    await page.getByRole('button', { name: l.taxData }).first().click()
    await shot(page, 'taxreturn', lang)
  })

  test(`rental objects screenshot (${lang})`, async ({ page }) => {
    mkdirSync(outDir, { recursive: true })
    const l = ui[lang]
    await openBook(page, propertiesLoansBook, 'Esimerkki Vuokraus Oy')
    await setLanguage(page, lang)
    await nav(page, l.properties)
    const charts = page.locator('.portfolio-charts')
    // The past only: a forecast to the last loan payment flattens the months that happened.
    const forecast = charts.locator('label', { hasText: l.forecast }).locator('input')
    if (await forecast.isChecked()) await forecast.uncheck()
    await charts.evaluate((el) => el.scrollIntoView({ block: 'start' }))
    await shot(page, 'cashflow', lang)
  })
}
