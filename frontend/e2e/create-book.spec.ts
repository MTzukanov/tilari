import { expect, test } from '@playwright/test'
import { clearTilariStorage, skipWebkitOpfs } from './helpers'

test.describe('create a new book', () => {
  test.beforeEach(({ browserName }) => {
    skipWebkitOpfs(browserName)
  })

  test('empty state creates a wasm working copy', async ({ page }) => {
    test.setTimeout(90_000)
    await clearTilariStorage(page)
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Ei kirjaa auki' })).toBeVisible()
    await page.getByRole('button', { name: 'Luo uusi kirja…' }).click()
    await expect(page.getByRole('dialog', { name: 'Uusi kirjanpito' })).toBeVisible()
    await page.getByLabel('Nimi', { exact: true }).fill('Uusi Testi Oy')
    await page.getByLabel('Y-tunnus').fill('1234567-1')
    await page.getByRole('button', { name: 'Luo kirja' }).click()
    await expect(page.getByRole('heading', { name: 'Uusi Testi Oy' })).toBeVisible({
      timeout: 60_000,
    })
    await expect(page.getByText('1234567-1')).toBeVisible()
    // A new book is not in the recent list yet; the menu still names it.
    await expect(page.getByRole('button', { name: /^Kirjanpitotiedosto/ })).toHaveText(/Uusi.Testi.Oy/)
    await page.getByRole('button', { name: 'Tallenna', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Uusi Testi Oy' })).toBeVisible()
  })

  test('the sample company opens from the empty state and from the ?demo link', async ({ page }) => {
    test.setTimeout(90_000)
    await clearTilariStorage(page)
    await page.goto('/')
    await page.getByRole('button', { name: 'Kokeile esimerkkiyrityksellä' }).click()
    await expect(page.getByRole('heading', { name: 'Esimerkki Konsultointi Oy' })).toBeVisible({
      timeout: 60_000,
    })
    await page.locator('.sidenav').getByRole('link', { name: 'Yhtiö' }).click()
    await expect(page.getByRole('heading', { name: 'Yhtiö', exact: true })).toBeVisible()

    // The link asks before it replaces the open book, then drops ?demo from the address.
    let asked = ''
    page.once('dialog', (dialog) => {
      asked = dialog.message()
      void dialog.accept()
    })
    await page.goto('/?demo')
    await expect(page.getByRole('heading', { name: 'Esimerkki Konsultointi Oy' })).toBeVisible({
      timeout: 60_000,
    })
    await expect.poll(() => asked).toContain('esimerkkiyritys')
    expect(new URL(page.url()).search).toBe('')
  })
})
