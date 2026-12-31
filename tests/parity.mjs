// Renders the sample app as real DOM and as converted React Native (Web) in Chrome, then compares both.
// Usage: npm run test:parity -- [chrome path] [screenshot folder]
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import { convert } from '../src/run.js'

const [executablePath, shots] = process.argv.slice(2)
const root = path.resolve(import.meta.dirname, '..')
const web = path.join(root, 'examples/tasks/web')
const POSITION_TOLERANCE = 6 // CSS pixels, for font metrics and form controls
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'nativeport-parity-'))
const out = path.join(work, 'app')

async function bundle(contents) {
  const { outputFiles } = await build({
    stdin: { contents, resolveDir: root, loader: 'jsx' },
    bundle: true, write: false, jsx: 'automatic', platform: 'browser',
    resolveExtensions: ['.web.js', '.js', '.jsx', '.ts', '.tsx', '.json'],
    nodePaths: [path.join(root, 'node_modules')],
    alias: { 'react-native': 'react-native-web', '@': path.join(out, 'src') },
    define: { 'process.env.NODE_ENV': '"production"', __DEV__: 'false' },
  })
  return outputFiles[0].text
}
const measure = () => {
  const rows = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode
    const text = node.textContent.trim()
    if (!text || node.parentElement.closest('script, select, style, details:not([open]) > :not(summary)')) continue
    const range = document.createRange()
    range.selectNodeContents(node)
    const { x, y } = range.getBoundingClientRect()
    if (!range.getClientRects().length) continue
    const css = getComputedStyle(node.parentElement)
    let box = node.parentElement
    while (box && getComputedStyle(box).backgroundColor === 'rgba(0, 0, 0, 0)') box = box.parentElement
    rows.push({ text, x, y, color: css.color, size: css.fontSize, weight: css.fontWeight,
      background: box && box !== document.body && box !== document.documentElement ? getComputedStyle(box).backgroundColor : 'page' })
  }
  return rows
}
try {
  await convert(web, out)
  const { views } = JSON.parse(fs.readFileSync(path.join(out, 'docs/conversion.json')))
  const view = views.find((v) => v.name === 'TasksTaskBoard')
  assert.deepEqual(view.required, [])
  const slashes = (p) => JSON.stringify(p.replaceAll('\\', '/'))
  const original = await bundle(`import { taskBoard } from ${slashes(path.join(web, 'tasks.js'))}; document.body.append(taskBoard())`)
  const converted = await bundle(`import { createRoot } from 'react-dom/client'
    import { ${view.name} as Screen } from ${slashes(path.join(out, view.file))}
    createRoot(document.getElementById('root')).render(<Screen />)`)
  const css = fs.readFileSync(path.join(web, 'style.css'), 'utf8')
  const browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' })
  let worst = 0
  try {
    for (const colorScheme of ['light', 'dark'])
      for (const width of [390, 800]) {
        const page = async (html, script) => {
          const p = await browser.newPage({ viewport: { width, height: 800 }, colorScheme })
          p.on('pageerror', (error) => { throw error })
          await p.setContent('<!doctype html><meta name="color-scheme" content="light dark">' + html)
          await p.addScriptTag({ content: script })
          await p.getByText('Tasks', { exact: true }).waitFor()
          return p
        }
        const before = await page(`<style>${css} :root{color-scheme:light dark}</style>`, original)
        const after = await page('<style>body{margin:0}</style><div id="root"></div>', converted)
        async function check(stage) {
          const label = [stage, colorScheme, width].join(' ')
          if (shots) {
            fs.mkdirSync(shots, { recursive: true })
            const name = label.replaceAll(' ', '-')
            await before.screenshot({ path: path.join(shots, name + '-web.png') })
            await after.screenshot({ path: path.join(shots, name + '-native.png') })
          }
          const expected = await before.evaluate(measure)
          const actual = (await after.evaluate(measure)).filter((r) => !/[\u25b8\u25be\u2022]/.test(r.text))
          assert.deepEqual(actual.map((r) => r.text), expected.map((r) => r.text), label)
          for (const [i, row] of expected.entries()) {
            for (const key of ['color', 'size', 'weight', 'background'])
              assert.equal(actual[i][key], row[key], `${label}: ${key} of "${row.text}"`)
            for (const axis of ['x', 'y']) {
              const gap = Math.abs(actual[i][axis] - row[axis])
              worst = Math.max(worst, gap)
              assert.ok(gap <= POSITION_TOLERANCE, `${label}: ${axis} of "${row.text}" is ${actual[i][axis]}, expected ${row[axis]}`)
            }
          }
        }
        const both = (action) => Promise.all([before, after].map(action))
        await check('start')
        await both((p) => p.getByRole('button', { name: 'Add', exact: true }).click())
        await check('empty-name')
        await both((p) => p.getByPlaceholder('New task').fill('Call Sam'))
        await both((p) => p.locator('input[type=checkbox]').click({ force: true }))
        await both((p) => p.getByRole('button', { name: 'Add', exact: true }).click())
        await check('added')
        assert.equal(await after.getByPlaceholder('New task').inputValue(), '')
        await both((p) => p.getByText('Done', { exact: true }).click())
        await check('filtered')
        await both((p) => p.getByText('Remove', { exact: true }).click())
        await both((p) => p.getByText('About this list').click())
        await check('removed')
        await both((p) => p.close())
      }
  } finally {
    await browser.close()
  }
  console.log('Parity passed: 5 stages, 2 themes, 2 widths. Largest offset', worst.toFixed(1) + 'px')
} finally {
  fs.rmSync(work, { recursive: true, force: true })
}
