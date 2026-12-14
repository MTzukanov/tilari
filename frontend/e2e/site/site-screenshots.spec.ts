import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { openBook, propertiesLoansBook } from '../helpers'

/**
 * Screenshots for the home pages in site/ (`npm run screenshots:site`): the invented book
 * `testdb/tilari-properties-loans.kitsas` only, never a real one. Writes site/img/{name}-{lang}.jpg;
 * sv and de pages use the English set.
 */
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const outDir = process.env.TILARI_SHOT_DIR ?? path.join(repoRoot, 'site', 'img')

/** Labels the script clicks, per UI language. */
const ui = {
  fi: { language: 'Suomi', properties: 'Vuokrakohteet', company: 'Yhtiö', reports: 'Raportit', balance: 'Tase ja tulos', forecast: 'Ennuste', taxData: 'Veroilmoituksen tiedot (6B)' },
  en: { language: 'English', properties: 'Rental objects', company: 'Company', reports: 'Reports', balance: 'Balance sheet and P&L', forecast: 'Forecast', taxData: 'Tax return data (6B)' },
} as const

type Lang = keyof typeof ui

async function shot(page: Page, name: string, lang: Lang) {
  await page.waitForTimeout(1200)
  await page.screenshot({ path: path.join(outDir, `${name}-${lang}.jpg`), type: 'jpeg', quality: 82 })
}

/** Opens a side-nav page, scrolled to the top. */
async function nav(page: Page, label: string) {
  await page.locator('nav a', { hasText: label }).first().click()
  await page.waitForTimeout(1500)
  await page.evaluate(() => {
    window.scrollTo(0, 0)
    for (const el of document.querySelectorAll('*')) if (el.scrollTop > 0) el.scrollTop = 0
  })
}

for (const lang of Object.keys(ui) as Lang[]) {
  test(`home page screenshots (${lang})`, async ({ page }) => {
    mkdirSync(outDir, { recursive: true })
    const l = ui[lang]
    await openBook(page, propertiesLoansBook, 'Esimerkki Vuokraus Oy')
    if (lang !== 'fi') {
      await page.goto('/#/settings')
      await page.getByLabel('Kieli').selectOption({ label: l.language })
      await expect(page.locator('nav a', { hasText: l.properties }).first()).toBeVisible()
    }

    await nav(page, l.reports)
    await page.getByText(l.balance, { exact: true }).first().click()
    await shot(page, 'balance', lang)

    await nav(page, l.properties)
    await shot(page, 'portfolio', lang)

    const charts = page.locator('.portfolio-charts')
    await charts.evaluate((el) => el.scrollIntoView({ block: 'start' }))
    // The past only: a forecast to the last loan payment flattens the months that happened.
    const forecast = charts.locator('label', { hasText: l.forecast }).locator('input')
    if (await forecast.isChecked()) await forecast.uncheck()
    await charts.evaluate((el) => el.scrollIntoView({ block: 'start' }))
    await shot(page, 'cashflow', lang)

    await nav(page, l.company)
    await shot(page, 'company', lang)

    const taxData = page.getByRole('button', { name: l.taxData }).first()
    if (await taxData.count()) {
      await taxData.click()
      await shot(page, 'taxreturn', lang)
    }
  })
}
