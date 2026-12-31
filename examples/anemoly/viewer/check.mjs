import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const output = process.argv[3] ?? 'phase-6'
const browser = await chromium.launch({ executablePath: process.argv[2] })
try {
  const page = await browser.newPage({ viewport: { width: 1320, height: 910 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 180))
  })
  await page.goto(pathToFileURL(resolve(output,'viewer.html')).href)
  page.setDefaultTimeout(3500)
  const click = (selector) => page.locator(selector).click()
  async function check(re) {
    for (const i of [0, 1]) {
      const frame = page.frameLocator('iframe').nth(i)
      await frame.locator('#content').filter({ hasText: re }).waitFor()
    }
  }
  try {
    await page.waitForTimeout(550)
    await page.screenshot({ path: output + '/preview.png' })

    await check(/70\.0/)
    const native = page.frameLocator('iframe').nth(1)
    async function compareChart() {
      const charts = []
      for (const i of [0, 1]) {
        const svg = page.frameLocator('iframe').nth(i).locator('#content svg').first()
        await svg.waitFor()
        charts.push(
          await svg.evaluate((el) =>
            Array.from(el.querySelectorAll('circle,polyline,path,rect,text'), (n) => [
              n.localName,
              ...['cx', 'cy', 'r', 'points', 'd', 'x', 'y', 'width', 'height'].map((k) =>
                n.getAttribute(k),
              ),
              n.textContent,
            ]),
          ),
        )
      }
      assert.ok(charts[0].length > 0)
      assert.deepEqual(charts[1], charts[0])
    }
    await compareChart()
    await page.locator('#width').selectOption('430')
    await check(/70\.0/)
    await page.waitForFunction(() => document.querySelector('iframe').clientWidth === 430)
    await click('[value=single]')
    await check(/70\.0/)
    await compareChart()
    assert.equal(await native.locator('svg circle').count(), 1)
    await click('[value=empty]')
    await check(/No weights yet/)
    assert.equal(await native.locator('svg').count(), 0)
    await page.fill('#kg', '72.5')
    await click('form button')
    await check(/72\.5/)
    await click('[value=full]')
    await native.getByRole('link', { name: 'History' }).click()
    await page.locator('#title').filter({ hasText: 'History' }).waitFor()
    await check(/72\.5/)
    await page.frameLocator('iframe').nth(1).getByText('Today', { exact: true }).first().click()
    const field = native.getByLabel('Weight in kg')
    await field.fill('0')
    assert.ok(await native.getByRole('button', { name: 'Save sample' }).isDisabled())
    await field.fill('69.8')
    await native.getByRole('button', { name: 'Save sample' }).click()
    await check(/69\.8/)
    await click('[value=patternsView]')
    await check(/Normal weight/)
    await click('#theme')
    await check(/Normal weight/)
    await click('[value=overview]')
    await check(/69\.8/)
    await compareChart()
    await click('[value=patternsView]')
    await click('[value=code]')
    assert.equal(await page.locator('pre').count(), 2)
    const code = await page.locator('pre').last().innerText()
    assert.match(code, /function WeightPatternsView/)
    assert.doesNotMatch(code, /undefined\n|replaceChildren|useFactory/)
    await click('[value=notes]')
    await page.getByText('Preview helpers', { exact: true }).waitFor()
    await page.setViewportSize({ width: 375, height: 800 })
    await click('[value=preview]')
    await check(/Normal weight/)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375)
    await page.waitForFunction(() => document.querySelector('iframe').clientWidth === 430)
    assert.deepEqual(errors, [])
    console.log('Browser checks passed')
  } catch (e) {
    console.log(errors.slice(0, 4))
    for (const f of page.frames()) console.log((await f.locator('body').innerText()).slice(0, 180))
    throw e
  }
} finally {
  await browser.close()
}
