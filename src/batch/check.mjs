import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { setTimeout as pause } from 'node:timers/promises'
import assert from 'node:assert/strict'
const [root, serial, folder = 'android-results'] = process.argv.slice(2)
if (!/^emulator-\d+$/.test(serial)) throw Error('Expected an Android emulator serial')
const pkg = 'dev.nativeport.batch'
const adb = (...args) =>
  execFileSync('adb', ['-s', serial, ...args], { timeout: 45000, maxBuffer: 20000000 })
const shell = (...args) =>
  adb('shell', ...args)
    .toString()
    .trim()
assert.equal(shell('getprop', 'ro.kernel.qemu'), '1')
assert.match(shell('pm', 'path', pkg), /package:/)
const { views } = JSON.parse(fs.readFileSync(path.join(root, 'batch.json')))
const dir = path.join(root, folder)
fs.mkdirSync(dir)
const write = (name, data) => fs.writeFileSync(path.join(dir, name), data)
const results = []
shell('am', 'start', '-S', '-W', '-n', pkg + '/.MainActivity')
const escape = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
function report() {
  write('results.json', JSON.stringify(results, null, 2))
  const counts = {}
  for (const r of results) counts[r.status] = (counts[r.status] || 0) + 1
  const cards = results
    .map(
      (r) =>
        `<article><a href="${r.image}"><img loading="lazy" src="${r.image}" alt="${escape(r.name)}"></a><h3>${escape(r.name)}</h3><b>${r.status}</b><p>${escape(r.file)} &middot; line ${r.line}</p><p>${escape(r.issue)}</p><small>Manual dependencies &middot; ${escape(r.required.join(', ') || 'None')}</small></article>`,
    )
    .join('')
  write(
    'index.html',
    `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>NativePort batch review</title><style>body{font:16px/1.5 system-ui;margin:4vw;color:#193526;background:#edf2ef}main{display:grid;gap:18px;grid-template-columns:repeat(auto-fit,minmax(min(270px,100%),1fr))}article{padding:16px;background:white;overflow-wrap:anywhere;border-radius:16px}img{width:100%;border-radius:10px}b{color:#974322}small{color:#496050}</style>NativePort / Android emulator<h1>Batch review</h1><h2>${results.length} of ${views.length} checked</h2>${Object.entries(
      counts,
    )
      .map(([key, n]) => key + ' ' + n)
      .join(
        ' &middot; ',
      )}<p>Rendered means Android exposed sample content. Some inputs use placeholders and inactive buttons. Check layout and behavior separately. Select any image for full size.</p><main>${cards}</main>`,
  )
}
for (const [i, view] of views.entries()) {
  let items
  for (let retry = 0; retry < 3; retry++) {
    await pause(450)
    const xml = adb('exec-out', 'uiautomator', 'dump', '/dev/tty').toString()
    items = Array.from(xml.matchAll(/<node [^>]+>/g), ([tag]) =>
      Object.fromEntries(Array.from(tag.matchAll(/([\w-]+)="([^"]*)"/g), ([, k, v]) => [k, v])),
    ).filter((n) => n.package === pkg)
    if (
      items.some((n) => n.text === view.name) &&
      items.some((n) => n.text === `Sample ${i + 1} of ${views.length}`)
    )
      break
  }
  assert.ok(
    items.some((n) => n.text === `Sample ${i + 1} of ${views.length}`),
    'Unexpected gallery position',
  )
  const index = items.findIndex((n) => n.text === view.name)
  assert.ok(index >= 0, 'Unexpected view at ' + view.name)
  const labels = items
    .slice(index + 1)
    .map((n) => n.text || n['content-desc'])
    .filter(Boolean)
    .slice(1)
  const issue =
    labels.find((t) => /^(Render failed|Needs fixture|Missing adapters)/.test(t)) ||
    (!labels.length ? 'No accessible content' : '')
  const status = !issue ? 'Rendered' : issue.startsWith('Render failed') ? 'Failed' : 'Review'
  const image = String(i + 1).padStart(2, '0') + '.png'
  write(image, adb('exec-out', 'screencap', '-p'))
  results.push({ ...view, status, image, issue })
  report()
  console.log(i + 1, view.name, status, issue)
  if (i + 1 < views.length) {
    const next = items.find((n) => n.text === 'Next' || n['content-desc'] === 'Next')
    const [x, y, u, v] = next.bounds.match(/\d+/g).map(Number)
    shell('input', 'tap', String(Math.floor((x + u) / 2)), String(Math.floor((y + v) / 2)))
  }
}
if (results.some((r) => r.status === 'Failed')) process.exitCode = 1
