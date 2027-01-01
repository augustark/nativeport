import { chromium } from 'playwright-core'
import { serveFolder } from './preview.js'

// A fixed clock and seed, so that two versions of a page draw the same content.
const FIXED_TIME = new Date('2026-06-15T10:00:00')
const SETTLE_MS = 300
const STILL = '*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important}'

export async function launch() {
  try {
    return await chromium.launch({ channel: 'chrome' })
  } catch (error) {
    throw Error('This command needs Google Chrome. ' + error.message.split('\n')[0])
  }
}
export async function openPage(context, url) {
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.clock.setFixedTime(FIXED_TIME)
  await page.addInitScript(() => {
    let seed = 1
    Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  })
  await page.goto(url, { waitUntil: 'load' })
  await page.addStyleTag({ content: STILL })
  await settle(page)
  return { page, errors }
}
export async function settle(page) {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(SETTLE_MS)
}

// Runs each page in Chrome and returns its markup after the script has drawn it.
export async function renderPages(root, pages) {
  const site = await serveFolder(root)
  const browser = await launch()
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
    const rendered = new Map()
    for (const file of pages) {
      const page = await context.newPage()
      await page.goto(`${site.url}/${encodeURI(file)}`, { waitUntil: 'load' })
      await settle(page)
      const markup = await page.evaluate(() => {
        // Typed values live outside the markup until they are written back.
        for (const field of document.querySelectorAll('input')) {
          if (/^(checkbox|radio)$/.test(field.type)) field.toggleAttribute('checked', field.checked)
          else if (field.type !== 'file' && field.value) field.setAttribute('value', field.value)
        }
        for (const field of document.querySelectorAll('textarea')) field.textContent = field.value
        for (const option of document.querySelectorAll('option')) option.toggleAttribute('selected', option.selected)
        return '<!doctype html>' + document.documentElement.outerHTML
      })
      rendered.set(file, markup)
      await page.close()
    }
    return rendered
  } finally {
    await browser.close()
    site.server.close()
    site.server.closeAllConnections()
  }
}
