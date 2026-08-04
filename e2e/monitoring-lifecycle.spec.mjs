import { expect, test } from 'playwright/test'

async function mockFreshLiveData(page) {
  const now = new Date()
  const date = now.toISOString().slice(0, 10)
  const previousDate = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10)
  const generatedAt = now.toISOString()
  const point = (day, price, liteIndex) => ({
    date: day, price, realizedPrice: 50_000, dma200: 90_000, wma200: 70_000,
    components: { dma200Percentile: 60, wma200Percentile: 70, realizedPricePercentile: 80 },
    contributingComponents: 3, liteIndex,
  })
  const history = [point(previousDate, 100_000, 60), point(date, 101_000, 61)]
  await page.route('**/api/summary', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({
    generatedAt, price: { currency: 'USD', sourceQuality: 'cross-source-spot', value: 101_000, agreement: 'verified', sources: [] },
  }) }))
  await page.route('**/api/bmri-lite/history', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({
    generatedAt, dataDate: date, historyStartDate: previousDate, historyLength: history.length, history,
    latest: history.at(-1), source: { name: 'Coin Metrics Community API', sourceQuality: 'community-api-derived', url: 'https://example.test' },
    methodology: 'Independent BMRI-lite', limitations: 'Not Full Checkonchain BMRI.',
  }) }))
}

test('a pre-drawdown monitored profile records BTC facts without a withdrawal recommendation', async ({ page }) => {
  await mockFreshLiveData(page)
  await page.goto('/')
  await expect(page.getByText('Live data unavailable')).toHaveCount(0)
  await page.getByRole('button', { name: 'Adjust scenario' }).click()
  const futureDate = new Date(Date.now() + 31 * 86_400_000).toISOString().slice(0, 7)
  await page.getByLabel('Drawdown starts').fill(futureDate)
  await page.getByRole('tab', { name: 'review' }).click()
  await page.getByRole('button', { name: 'Start monitoring this plan' }).click()
  await expect(page.getByRole('heading', { name: 'No withdrawal is planned this month' })).toBeVisible()
  await page.getByPlaceholder('0.00000000').fill('0.125')
  await page.getByRole('button', { name: 'Record BTC added' }).click()
  await page.getByPlaceholder('Observed BTC balance').fill('1.125')
  await page.getByRole('button', { name: 'Reconcile balance' }).click()
  await page.reload()
  await page.getByRole('tab', { name: 'review' }).click()
  await page.getByText('Show review history and audit trail').click()
  await expect(page.getByRole('cell', { name: 'btc added' })).toBeVisible()
  await expect(page.getByRole('cell', { name: '1.12500000' })).toBeVisible()
  await expect(page.getByText('Balance reconciliations')).toBeVisible()
})

test('plan-view tabs support keyboard selection and focus transfer', async ({ page }) => {
  await mockFreshLiveData(page)
  await page.goto('/')
  const tabs = page.getByRole('tab')
  await tabs.nth(0).focus()
  await page.keyboard.press('ArrowRight')
  await expect(tabs.nth(1)).toBeFocused()
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('End')
  await expect(tabs.nth(4)).toBeFocused()
  await expect(tabs.nth(4)).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Home')
  await expect(tabs.nth(0)).toBeFocused()
  await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true')
})

test('exported browser-local profile imports as a complete separate profile', async ({ page, browser }) => {
  await mockFreshLiveData(page)
  await page.goto('/')
  await page.getByRole('tab', { name: 'review' }).click()
  await page.getByRole('button', { name: 'Start monitoring this plan' }).click()
  await page.getByPlaceholder('0.00000000').fill('0.25')
  await page.getByRole('button', { name: 'Record BTC added' }).click()
  await page.getByPlaceholder('Observed BTC balance').fill('1.25')
  await page.getByRole('button', { name: 'Reconcile balance' }).click()
  await page.getByRole('button', { name: 'Plan tools' }).click()
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export' }).click()
  const exported = await downloadPromise
  const importedContext = await browser.newContext()
  const importedPage = await importedContext.newPage()
  await mockFreshLiveData(importedPage)
  await importedPage.goto('/')
  await importedPage.getByRole('button', { name: 'Plan tools' }).click()
  await importedPage.getByRole('button', { name: 'Adjust scenario' }).click()
  const chooserPromise = importedPage.waitForEvent('filechooser')
  await importedPage.getByRole('button', { name: 'Import' }).click()
  const chooser = await chooserPromise
  await chooser.setFiles(await exported.path())
  await expect(importedPage.getByText(/Imported complete profile/)).toBeVisible()
  await expect(importedPage.getByRole('list', { name: 'Saved profiles' }).getByRole('listitem')).toHaveCount(2)
  const importedProfile = importedPage.getByRole('button', { name: /imported/ }).filter({ hasText: /imported/ })
  await expect(importedProfile).toHaveCount(1)
  await importedProfile.click()
  await importedPage.getByRole('tab', { name: 'review' }).click()
  await importedPage.getByText('Show review history and audit trail').click()
  await expect(importedPage.getByRole('cell', { name: 'btc added' })).toBeVisible()
  await expect(importedPage.getByRole('cell', { name: '1.25000000' })).toBeVisible()
  await importedContext.close()
})
