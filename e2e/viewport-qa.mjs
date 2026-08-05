import { chromium } from 'playwright'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const baseURL = process.env.QA_BASE_URL ?? 'http://127.0.0.1:5173'
const outputDir = path.resolve('.qa/viewport')
const viewport = { width: 390, height: 844 }
const tabs = ['Your plan', 'Income ranges', 'backtest', 'review', 'How it works']

await mkdir(outputDir, { recursive: true })
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport })
const errors = []
page.on('console', message => {
  if (message.type() === 'error') errors.push(`console: ${message.text()}`)
})
page.on('pageerror', error => errors.push(`pageerror: ${error.message}`))

try {
  await page.goto(baseURL, { waitUntil: 'networkidle' })
  await page.getByRole('tab', { name: 'Your plan' }).waitFor()

  const evidence = []
  for (const tab of tabs) {
    await page.getByRole('tab', { name: tab, exact: true }).click()
    await page.waitForTimeout(150)
    const metrics = await page.evaluate(() => ({
      fitsViewport: document.documentElement.scrollWidth <= window.innerWidth,
      pageWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
      selectedTab: document.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim() ?? null,
      tablistScrollWidth: document.querySelector('[role="tablist"]')?.scrollWidth ?? null,
      tablistClientWidth: document.querySelector('[role="tablist"]')?.clientWidth ?? null,
      horizontalScrollers: [...document.querySelectorAll('*')]
        .map(element => ({ overflowX: getComputedStyle(element).overflowX, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth }))
        .filter(element => element.overflowX === 'auto' && element.scrollWidth > element.clientWidth),
    }))
    evidence.push({ tab, ...metrics })
    await page.screenshot({ path: path.join(outputDir, `${tab.toLowerCase().replaceAll(' ', '-')}.png`), fullPage: true })
  }

  await page.getByRole('tab', { name: 'How it works', exact: true }).click()
  const firstDetails = page.locator('details').first()
  const detailsInitiallyOpen = await firstDetails.getAttribute('open')
  await firstDetails.locator('summary').click()
  await page.screenshot({ path: path.join(outputDir, 'how-it-works-expanded.png'), fullPage: true })

  await page.getByRole('button', { name: 'Adjust scenario', exact: true }).click()
  await page.waitForTimeout(150)
  const scenario = await page.evaluate(() => ({
    fitsViewport: document.documentElement.scrollWidth <= window.innerWidth,
    expanded: document.querySelector('[aria-expanded="true"][aria-controls]')?.getAttribute('aria-controls') ?? null,
    focused: document.activeElement?.id || document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent?.trim() || null,
  }))
  await page.screenshot({ path: path.join(outputDir, 'scenario-expanded.png'), fullPage: true })

  await page.getByRole('button', { name: 'Your plans', exact: true }).click()
  await page.waitForTimeout(150)
  const planTools = await page.evaluate(() => ({
    fitsViewport: document.documentElement.scrollWidth <= window.innerWidth,
    visible: [...document.querySelectorAll('h2, h3')].some(heading => heading.textContent?.trim() === 'Your plans'),
  }))
  await page.getByRole('button', { name: 'Backup / restore', exact: true }).click()
  await page.waitForTimeout(150)
  const backupRestore = await page.evaluate(() => ({
    fitsViewport: document.documentElement.scrollWidth <= window.innerWidth,
    visible: document.querySelector('#backup-restore-panel') !== null,
  }))
  await page.screenshot({ path: path.join(outputDir, 'plan-tools-expanded.png'), fullPage: true })

  const report = { baseURL, viewport, errors, detailsInitiallyOpen: detailsInitiallyOpen !== null, scenario, planTools, backupRestore, evidence }
  await writeFile(path.join(outputDir, 'evidence.json'), `${JSON.stringify(report, null, 2)}\n`)
  if (errors.length > 0 || evidence.some(item => !item.fitsViewport) || !scenario.fitsViewport || scenario.expanded !== 'scenario-panel' || scenario.focused !== 'scenario-heading' || !planTools.fitsViewport || !planTools.visible || !backupRestore.fitsViewport || !backupRestore.visible) process.exitCode = 1
} finally {
  await browser.close()
}
