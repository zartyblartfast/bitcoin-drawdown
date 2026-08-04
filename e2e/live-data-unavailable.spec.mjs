import { expect, test } from 'playwright/test'

test('failed live data clears the plan and Retry issues a fresh request', async ({ page }) => {
  let summaryRequests = 0
  let bmriRequests = 0
  await page.route('**/api/summary', async route => {
    summaryRequests += 1
    await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'offline' }) })
  })
  await page.route('**/api/bmri-lite/history', async route => {
    bmriRequests += 1
    await route.abort()
  })

  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Live data unavailable' })).toBeVisible()
  await expect(page.getByRole('main', { name: 'Plan workspace' })).toBeEmpty()
  const requestsBeforeRetry = { summary: summaryRequests, bmri: bmriRequests }
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect.poll(() => summaryRequests).toBeGreaterThan(requestsBeforeRetry.summary)
  await expect.poll(() => bmriRequests).toBeGreaterThan(requestsBeforeRetry.bmri)
})
