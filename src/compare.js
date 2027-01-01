import fs from 'node:fs'
import path from 'node:path'
import { buildApp, serveFolder, startApp } from './preview.js'
import { launch, openPage } from './browser.js'

const WIDTHS = [390, 768, 1280]
const THEMES = ['light', 'dark']
const HEIGHT = 900
const MAX_SHOT_HEIGHT = 6000
const MAX_CLICKS = 40
const POSITION_TOLERANCE = 1
const PIXEL_TOLERANCE = 16
const LISTED = 50
const START_TIMEOUT_MS = 60000
const AT_ONCE = 3

// Runs in the page. Lists every drawn element with its place, text and style.
function measure() {
  const STYLE = ['display', 'position', 'visibility', 'opacity', 'color', 'backgroundColor', 'backgroundImage', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'borderTopColor', 'borderRadius', 'boxShadow', 'filter', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineHeight', 'textAlign', 'textDecorationLine', 'textTransform', 'whiteSpace', 'overflowX', 'overflowY', 'zIndex', 'transform', 'translate', 'scale', 'rotate', 'cursor', 'fill', 'stroke', 'strokeWidth', 'maskImage', 'objectFit']
  const PSEUDO = ['content', 'display', 'width', 'height', 'color', 'backgroundColor', 'backgroundImage', 'opacity', 'transform', 'translate', 'top', 'left']
  const pick = (css, keys) => Object.fromEntries(keys.map((key) => [key, css[key]]))
  const rows = []
  const SKIPPED = 'script, style, link, template, noscript, nextjs-portal, next-route-announcer'
  const describe = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + [...el.classList].map((c) => '.' + c).join('')
  function visit(el, depth) {
    // Next puts an empty hidden div at the start of the body.
    const isNextMarker = el.matches('body > div[hidden]') && el.attributes.length === 1 && !el.children.length && !el.textContent
    if (el.matches(SKIPPED) || isNextMarker) return
    const css = getComputedStyle(el)
    const { x, y, width, height } = el.getBoundingClientRect()
    const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join(' ').replace(/\s+/g, ' ').trim()
    const style = pick(css, STYLE)
    for (const pseudo of ['::before', '::after']) {
      const other = getComputedStyle(el, pseudo)
      if (other.content !== 'none' && other.content !== 'normal') for (const [key, value] of Object.entries(pick(other, PSEUDO))) style[pseudo + ' ' + key] = value
    }
    // Both servers are on this computer, so only the port in an address differs.
    for (const key in style) style[key] = style[key].replace(/url\([^)]*\/([^/)]*?)(-[\w-]{8}|\.[\w-]{6,})?(\.\w+)"?\)/g, 'url($1$3)')
    rows.push({ name: describe(el), depth, text, value: el.value === undefined ? '' : String(el.value), box: [x + scrollX, y + scrollY, width, height], style })
    for (const child of el.children) visit(child, depth + 1)
  }
  // Scripts can animate too. Compare where each movement ends, not where it happens to be.
  for (const animation of document.getAnimations()) {
    try { animation.finish() } catch { animation.cancel() }
  }
  visit(document.body, 0)
  return rows
}

export function differences(before, after) {
  const found = []
  for (let i = 0; i < Math.max(before.length, after.length); i++) {
    const [a, b] = [before[i], after[i]]
    if (!a || !b || a.name !== b.name || a.depth !== b.depth) {
      found.push({ element: a?.name ?? 'nothing', what: 'element', original: a?.name ?? 'missing', converted: b?.name ?? 'missing' })
      // Later rows no longer describe the same elements.
      break
    }
    const add = (what, original, converted) => found.push({ element: a.name, what, original, converted, box: a.box })
    if (a.text !== b.text) add('text', a.text, b.text)
    if (a.value !== b.value) add('value', a.value, b.value)
    if (a.box.some((v, j) => Math.abs(v - b.box[j]) > POSITION_TOLERANCE)) add('position', a.box.map((v) => v.toFixed(1)).join(', '), b.box.map((v) => v.toFixed(1)).join(', '))
    for (const key of new Set([...Object.keys(a.style), ...Object.keys(b.style)])) if (a.style[key] !== b.style[key]) add(key, a.style[key], b.style[key])
  }
  return found
}

async function screenshot(page) {
  const height = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, innerHeight))
  const { width } = page.viewportSize()
  return page.screenshot({ fullPage: true, clip: { x: 0, y: 0, width, height: Math.min(height, MAX_SHOT_HEIGHT) }, animations: 'disabled' })
}

// Runs in an empty page. Paints changed pixels red over a faded original.
async function diffImages([first, second, tolerance]) {
  const load = async (data) => createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob())
  const images = await Promise.all([load(first), load(second)])
  const width = Math.max(...images.map((i) => i.width))
  const height = Math.max(...images.map((i) => i.height))
  const [a, b] = images.map((image) => {
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext('2d')
    context.drawImage(image, 0, 0)
    return { canvas, context, pixels: context.getImageData(0, 0, width, height) }
  })
  let changed = 0
  for (let i = 0; i < a.pixels.data.length; i += 4) {
    const isSame = [0, 1, 2, 3].every((c) => Math.abs(a.pixels.data[i + c] - b.pixels.data[i + c]) <= tolerance)
    if (isSame) a.pixels.data[i + 3] = 60
    else {
      changed++
      a.pixels.data.set([230, 30, 60, 255], i)
    }
  }
  a.context.putImageData(a.pixels, 0, 0)
  const blob = await a.canvas.convertToBlob()
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let text = ''
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return { changed, share: changed / (width * height), image: btoa(text) }
}

// Presses the nth control that is on screen in the page's own order. Links that leave the page are left out.
function press(index) {
  const isShown = (el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !el.disabled
  const controls = [...document.querySelectorAll('button, summary, [role="button"], [role="tab"], input[type="checkbox"], input[type="radio"], a[href^="#"], label[for]')].filter(isShown)
  const control = controls[index]
  if (!control) return null
  const label = (control.getAttribute('aria-label') ?? control.textContent).replace(/\s+/g, ' ').trim().slice(0, 60)
  control.click()
  return `${control.tagName.toLowerCase()} "${label || control.id || control.type || ''}"`
}

async function compareBehavior(contexts, urls) {
  const [before, after] = await Promise.all(contexts.map((context, i) => openPage(context, urls[i])))
  const both = (action) => Promise.all([before.page, after.page].map(action))
  const results = []
  // Differences from before the first press are already listed with the screenshots.
  const known = new Set(differences(...(await both((page) => page.evaluate(measure)))).map((d) => JSON.stringify(d)))
  for (let i = 0; i < MAX_CLICKS; i++) {
    const [first, second] = await both((page) => page.evaluate(press, i))
    if (first === null && second === null) break
    await both((page) => page.waitForTimeout(60))
    if (first !== second) {
      results.push({ control: first ?? second, differences: [{ element: 'control', what: 'order', original: first ?? 'missing', converted: second ?? 'missing' }] })
      break
    }
    const [a, b] = await both((page) => page.evaluate(measure))
    results.push({ control: first, differences: differences(a, b).filter((d) => !known.has(JSON.stringify(d))) })
    if (results.at(-1).differences.length) break
  }
  const [oldErrors, newErrors] = [before.errors, after.errors]
  await both((page) => page.close())
  return { results, oldErrors, newErrors }
}

async function waitFor(url, child) {
  const until = Date.now() + START_TIMEOUT_MS
  while (Date.now() < until && child.exitCode === null) {
    try { await fetch(url); return } catch { await new Promise((resolve) => setTimeout(resolve, 150)) }
  }
  throw Error('The built app did not start')
}

export async function compareApp({ root, app, kind, views, isSnapshot }, log = console.log) {
  log('Building the app')
  await buildApp(app, kind)
  const out = path.join(app, 'compare-report')
  fs.rmSync(out, { recursive: true, force: true })
  fs.mkdirSync(out)
  const site = await serveFolder(root)
  const { child, url } = await startApp(app, kind, 'serve', 'ignore')
  let browser
  try {
    await waitFor(url, child)
    browser = await launch()
    const pages = []
    for (const view of views) {
      const urls = [`${site.url}/${encodeURI(view.page)}`, url + encodeURI(view.url)]
      const sizes = THEMES.flatMap((theme) => WIDTHS.map((width) => ({ theme, width })))
      const shots = []
      const check = async ({ theme, width }) => {
        const contexts = await Promise.all(urls.map(() => browser.newContext({ viewport: { width, height: HEIGHT }, colorScheme: theme })))
        const opened = await Promise.all(contexts.map((context, i) => openPage(context, urls[i])))
        const [before, after] = await Promise.all(opened.map(({ page }) => page.evaluate(measure)))
        const images = await Promise.all(opened.map(({ page }) => screenshot(page)))
        const blank = await contexts[0].newPage()
        const pixels = await blank.evaluate(diffImages, [...images.map((i) => i.toString('base64')), PIXEL_TOLERANCE])
        const name = `${view.page.replace(/[^\w-]+/g, '-')}-${width}-${theme}`
        for (const [suffix, data] of [['original', images[0]], ['converted', images[1]], ['difference', Buffer.from(pixels.image, 'base64')]]) fs.writeFileSync(path.join(out, `${name}-${suffix}.png`), data)
        await Promise.all(contexts.map((context) => context.close()))
        return { theme, width, name, elements: before.length, share: pixels.share, differences: differences(before, after), oldErrors: opened[0].errors, newErrors: opened[1].errors }
      }
      for (let i = 0; i < sizes.length; i += AT_ONCE) shots.push(...(await Promise.all(sizes.slice(i, i + AT_ONCE).map(check))))
      // A snapshot has no script, so there is no behavior to compare.
      let behavior = { results: [], oldErrors: [], newErrors: [] }
      if (!isSnapshot) {
        const contexts = await Promise.all(urls.map(() => browser.newContext({ viewport: { width: 1280, height: HEIGHT } })))
        behavior = await compareBehavior(contexts, urls)
        await Promise.all(contexts.map((context) => context.close()))
      }
      const failed = behavior.results.filter((r) => r.differences.length)
      const isMatch = shots.every((s) => !s.differences.length && s.newErrors.length <= s.oldErrors.length) && !failed.length && behavior.newErrors.length <= behavior.oldErrors.length
      pages.push({ page: view.page, shots, behavior, isMatch })
      const worst = Math.max(...shots.map((s) => s.share))
      log(`${isMatch ? 'Match' : 'Different'}  ${view.page}: ${shots[0].elements} elements, ${shots.reduce((n, s) => n + s.differences.length, 0)} differences, up to ${(worst * 100).toFixed(2)}% of pixels, ${behavior.results.length - failed.length} of ${behavior.results.length} clicks the same`)
    }
    const report = path.join(out, 'index.html')
    fs.writeFileSync(report, reportPage(pages))
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(pages, null, 2))
    log('Report: ' + report)
    return { pages, report, isMatch: pages.every((p) => p.isMatch) }
  } finally {
    await browser?.close()
    child.kill()
    site.server.close()
    site.server.closeAllConnections()
  }
}

const escape = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
function differenceTable(list) {
  if (!list.length) return '<p>No differences.</p>'
  const rows = list.slice(0, LISTED).map((d) => `<tr><td>${escape(d.element)}</td><td>${escape(d.what)}</td><td>${escape(d.original)}</td><td>${escape(d.converted)}</td></tr>`)
  return `<table><thead><tr><th>Element</th><th>What</th><th>Original</th><th>Converted</th></tr></thead><tbody>${rows.join('')}</tbody></table>${list.length > LISTED ? `<p>${list.length - LISTED} more in report.json.</p>` : ''}`
}
const reportPage = (pages) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Comparison report</title>
<style>
:root { color-scheme: light dark; } body { max-width: 90rem; margin: 0 auto; padding: 1rem; font: 15px/1.5 system-ui, sans-serif; }
summary { padding: 0.5rem 0; cursor: pointer; } .shots { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1rem; } figure { margin: 0; } img { width: 100%; border: 1px solid #8886; }
table { border-collapse: collapse; } td, th { padding: 0.25rem 0.75rem; border-bottom: 1px solid #8886; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
</style></head><body><h1>Comparison report</h1>
${pages.map(({ page, shots, behavior, isMatch }) => `<h2>${escape(page)}: ${isMatch ? 'match' : 'different'}</h2>
${shots.map((s) => `<details${s.differences.length ? ' open' : ''}><summary>${s.width} px, ${s.theme}: ${s.differences.length} differences in ${s.elements} elements, ${(s.share * 100).toFixed(2)}% of pixels</summary>
<div class="shots">${['original', 'converted', 'difference'].map((kind) => `<figure><figcaption>${kind}</figcaption><img loading="lazy" src="${s.name}-${kind}.png" alt="${kind} at ${s.width} px, ${s.theme}"></figure>`).join('')}</div>${differenceTable(s.differences)}${s.newErrors.map((e) => `<p>Error in the app: ${escape(e)}</p>`).join('')}</details>`).join('')}
<h3>Behavior</h3><p>${behavior.results.length} controls pressed, one after another.</p>${behavior.results.filter((r) => r.differences.length).map((r) => `<p>After ${escape(r.control)}:</p>${differenceTable(r.differences)}`).join('')}${behavior.newErrors.map((e) => `<p>Error in the app: ${escape(e)}</p>`).join('')}`).join('')}
</body></html>
`
