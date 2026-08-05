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

test('scenario number fields can be cleared and retyped without selecting the existing value', async ({ page }) => {
  await mockFreshLiveData(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Adjust scenario' }).click()
  const ageThen = page.getByLabel('Age then')
  await ageThen.focus()
  await page.keyboard.press('End')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Backspace')
  await expect(ageThen).toHaveValue('')
  await ageThen.pressSequentially('67')
  await expect(ageThen).toHaveValue('67')
})

test('scenario month fields can be cleared and retyped without selecting the existing value', async ({ page }) => {
  await mockFreshLiveData(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Adjust scenario' }).click()
  for (const fieldName of ['Position as-of', 'Drawdown starts']) {
    const field = page.getByLabel(fieldName)
    await field.focus()
    await page.keyboard.press('End')
    for (let index = 0; index < 7; index += 1) await page.keyboard.press('Backspace')
    await expect(field).toHaveValue('')
    await field.pressSequentially('2027-03')
    await expect(field).toHaveValue('2027-03')
  }
})

test('saved plans can be renamed directly and show an update time', async ({ page }) => {
  await mockFreshLiveData(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Your plans' }).click()
  page.once('dialog', dialog => dialog.accept('Taxable Bitcoin plan'))
  await page.getByRole('button', { name: 'Rename My Bitcoin drawdown plan' }).click()
  await expect(page.getByRole('status')).toContainText('Renamed plan to Taxable Bitcoin plan.')
  await expect(page.getByRole('button', { name: /Taxable Bitcoin plan.*Current plan/ })).toBeVisible()
  await expect(page.getByText(/Updated \d{2} \w{3} \d{4}, \d{2}:\d{2}/)).toBeVisible()
})

test('renaming an inactive plan persists without changing the active plan', async ({ page }) => {
  await mockFreshLiveData(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Your plans' }).click()
  await page.getByRole('button', { name: 'New plan' }).click()
  const renameButtons = page.getByRole('button', { name: 'Rename My Bitcoin drawdown plan' })
  await expect(renameButtons).toHaveCount(2)
  const activeIdBeforeRename = await page.evaluate(() => JSON.parse(localStorage.getItem('bitcoin-drawdown:profile-library') ?? '{}').activeProfileId)
  page.once('dialog', dialog => dialog.accept('Original scenario'))
  await renameButtons.nth(0).click()
  await expect(page.getByRole('status')).toContainText('Renamed plan to Original scenario.')
  await expect(page.getByRole('button', { name: /My Bitcoin drawdown plan.*Current plan/ })).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: 'Original scenario' }).getByRole('button').first()).toBeVisible()

  const afterRename = await page.evaluate(() => JSON.parse(localStorage.getItem('bitcoin-drawdown:profile-library') ?? '{}'))
  expect(afterRename.activeProfileId).toBe(activeIdBeforeRename)
  expect(afterRename.profiles).toHaveLength(2)
  expect(afterRename.profiles.find(profile => profile.name === 'Original scenario')?.id).not.toBe(activeIdBeforeRename)

  await page.reload()
  const activeIdAfterReload = await page.evaluate(() => JSON.parse(localStorage.getItem('bitcoin-drawdown:profile-library') ?? '{}').activeProfileId)
  expect(activeIdAfterReload).toBe(activeIdBeforeRename)
  await page.getByRole('button', { name: 'Your plans' }).click()
  await expect(page.getByRole('button', { name: /My Bitcoin drawdown plan.*Current plan/ })).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: 'Original scenario' }).getByRole('button').first()).toBeVisible()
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
  await page.getByRole('button', { name: 'Your plans' }).click()
  await page.getByRole('button', { name: 'Backup / restore' }).click()
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download backup' }).click()
  const exported = await downloadPromise
  const importedContext = await browser.newContext()
  const importedPage = await importedContext.newPage()
  await mockFreshLiveData(importedPage)
  await importedPage.goto('/')
  await importedPage.getByRole('button', { name: 'Your plans' }).click()
  await importedPage.getByRole('button', { name: 'Backup / restore' }).click()
  const chooserPromise = importedPage.waitForEvent('filechooser')
  await importedPage.getByRole('button', { name: 'Restore backup' }).click()
  const chooser = await chooserPromise
  await chooser.setFiles(await exported.path())
  await expect(importedPage.getByRole('status')).toContainText('opened it')
  await expect(importedPage.getByRole('list', { name: 'Saved plans' }).getByRole('listitem')).toHaveCount(2)
  await expect(importedPage.getByRole('button', { name: /imported.*Current plan/ })).toBeVisible()
  await importedPage.getByRole('tab', { name: 'review' }).click()
  await importedPage.getByText('Show review history and audit trail').click()
  await expect(importedPage.getByRole('cell', { name: 'btc added' })).toBeVisible()
  await expect(importedPage.getByRole('cell', { name: '1.25000000' })).toBeVisible()
  await importedContext.close()
})
