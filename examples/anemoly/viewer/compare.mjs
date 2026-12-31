import { chromium } from 'playwright-core'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { comparePixels } from './diff.js'
import { report } from './report.mjs'

const source = resolve(process.argv[3] || 'phase-6', 'viewer.html')
const output = resolve(process.argv[4] || 'phase-7')
mkdirSync(output, { recursive: true })
const browser = await chromium.launch({ executablePath: process.argv[2] })
const results = []
try {
  const page = await browser.newPage({
    viewport: { width: 1000, height: 3200 },
  })
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.clock.setFixedTime(new Date('2026-12-31T12:00:00'))
  await page.goto(pathToFileURL(source).href)
  await page.addScriptTag({ content: comparePixels.toString() })
  const screens = await page
    .locator('#screens button')
    .evaluateAll((items) => items.map((b) => b.value))
  if (!screens.length) throw Error('No screens')
  for (const name of screens)
    for (const state of ['full', 'single', 'empty'])
      for (const theme of ['light', 'dark'])
        for (const width of [390, 320, 430]) {
          const config = { name, state, theme, width }
          await page.evaluate(({ name, state, theme, width }) => {
            screen = data.screens.find((s) => s.source === name)
            mode = state
            dark = theme === 'dark'
            fit.disconnect()
            const pair = document.createElement('div')
            pair.style.cssText = 'position:fixed;top:0;left:0;display:flex'
            for (const side of ['original', 'draft']) {
              const el = document.createElement('iframe')
              el.setAttribute('sandbox', 'allow-scripts')
              el.style.cssText =
                'border:none;transform:none;width:' + width + 'px;height:800px'
              el.srcdoc = frame(side)
              pair.append(el)
            }
            document.body.replaceChildren(pair)
          }, config)
          const heights = await Promise.all(
            [0, 1].map(async (i) => {
              const content = page
                .frameLocator('iframe')
                .nth(i)
                .locator('#content')
              await content
                .locator(':scope > *')
                .first()
                .waitFor({ state: 'attached' })
              return content.evaluate(async (el) => {
                document.querySelector('.preview-top').remove()
                if (window.sample.side === 'draft') {
                  const button = Array.from(
                    el.querySelectorAll('[role=button],button'),
                  ).find((b) =>
                    /^(Add weight|Edit today.s weight)$/.test(
                      b.innerText.trim(),
                    ),
                  )
                  if (
                    !button?.nextElementSibling?.querySelector('a,[role=link]')
                  )
                    throw Error('Unknown viewer controls')
                  button.nextElementSibling.remove()
                  button.remove()
                }
                await document.fonts.ready
                await new Promise((done) =>
                  requestAnimationFrame(() => requestAnimationFrame(done)),
                )
                if (!el.innerText.trim()) throw Error('Empty preview')
                return Math.ceil(el.getBoundingClientRect().bottom) + 36
              })
            }),
          )
          const height = Math.max(...heights)
          if (height > 3200) throw Error('Preview exceeds capture height')
          await page.evaluate(
            (h) =>
              document
                .querySelectorAll('iframe')
                .forEach((f) => (f.style.height = h + 'px')),
            height,
          )
          const shot = await page.screenshot({
            clip: { x: 0, y: 0, width: width * 2, height },
            animations: 'disabled',
          })
          const { images, ...stats } = await page.evaluate(async (png) => {
            const img = new Image()
            img.src = 'data:image/png;base64,' + png
            await img.decode()
            const canvas = document.createElement('canvas')
            const w = (canvas.width = img.width / 2)
            const h = (canvas.height = img.height)
            const ctx = canvas.getContext('2d')
            const images = []
            function read(x) {
              ctx.drawImage(img, -x, 0)
              images.push(canvas.toDataURL())
              return ctx.getImageData(0, 0, w, h)
            }
            const a = read(0),
              b = read(w)
            const stats = comparePixels(a.data, b.data, w)
            ctx.putImageData(b, 0, 0)
            images.push(canvas.toDataURL())
            return { images, ...stats }
          }, shot.toString('base64'))
          if (errors.length || stats.height !== height)
            throw Error(errors.join(', ') || 'Clipped screenshot')
          const files = images.map((url, i) => {
            const file =
              [results.length, ['web', 'draft', 'diff'][i]].join('-') + '.png'
            writeFileSync(
              resolve(output, file),
              Buffer.from(url.split(',')[1], 'base64'),
            )
            return file
          })
          results.push({ ...config, ...stats, heights, files })
        }
  results.sort((a, b) => b.percent - a.percent)
  writeFileSync(
    resolve(output, 'results.json'),
    JSON.stringify(results, null, 2),
  )
  writeFileSync(resolve(output, 'index.html'), report(results))
  console.log(results.length, 'comparisons', output)
} finally {
  await browser.close()
}
