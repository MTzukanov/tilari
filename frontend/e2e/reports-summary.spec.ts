import { expect, test } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { openBook, selectYear } from './helpers'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
/** The invented consulting company: deposit interest each quarter and a grant in 2025 as other income. */
const demoBook = path.join(repoRoot, 'testdb', 'tilari-demo.kitsas')

test.describe('summary report options', () => {
  test('other income stacked or merged and an expenses bar, remembered, on a phone too', async ({ page }) => {
    test.setTimeout(120_000)
    await openBook(page, demoBook, 'Esimerkki Konsultointi Oy')
    await page.goto('/#/overview')
    await selectYear(page, '2025-12-31')
    const months = page.locator('.overview-panel').first()
    const options = page.locator('.overview-options')

    // Default: liikevaihto and tulos only, as before.
    await expect(months.locator('.overview-legend')).toHaveText(/^Liikevaihto\s*Tulos$/)
    await expect(months.locator('rect.overview-bar-other')).toHaveCount(0)
    await expect(options.getByRole('radio', { name: 'Pinottuna' })).toBeDisabled()

    // Stacked: other income sits on the turnover bar in the quarters' last months.
    await options.getByRole('checkbox', { name: 'Näytä muut tuotot' }).check()
    await expect(months.locator('.overview-legend')).toContainText('Muut tuotot')
    await expect(months.locator('rect.overview-bar-other')).toHaveCount(4)
    await expect(page.locator('.overview-kpi-label', { hasText: /^Muut tuotot$/ })).toBeVisible()

    // Merged: one income bar, no segments.
    await options.getByText('Yhdistettynä').click()
    await expect(months.locator('rect.overview-bar-other')).toHaveCount(0)
    await expect(months.locator('rect.overview-bar-income')).toHaveCount(12)
    await expect(page.locator('.overview-kpi-label', { hasText: /^Tulot yhteensä$/ })).toBeVisible()

    await options.getByRole('checkbox', { name: 'Näytä kulut' }).check()
    await expect(months.locator('rect.overview-bar-expense')).toHaveCount(12)

    // Remembered after a reload.
    await page.reload()
    await expect(page.locator('.overview-options').getByRole('checkbox', { name: 'Näytä kulut' })).toBeChecked({
      timeout: 60_000,
    })
    await expect(page.locator('.overview-options').getByRole('radio', { name: 'Yhdistettynä' })).toBeChecked()

    // A phone: the options stack and nothing runs off the side.
    await page.setViewportSize({ width: 375, height: 800 })
    await expect(page.locator('.overview-options')).toBeVisible()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(0)
  })
})
