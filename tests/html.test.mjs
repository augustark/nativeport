import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { behaviorModule } from '../src/behavior.js'
import { differences } from '../src/compare.js'
import { convert } from '../src/run.js'

const example = path.resolve(import.meta.dirname, '../examples/html')
const quiet = async (action) => {
  const log = console.log
  console.log = () => {}
  try { return await action() } finally { console.log = log }
}
async function project(files, options = { to: 'react' }) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'nativeport-html-'))
  const source = path.join(work, 'web')
  const app = path.join(work, 'app')
  const write = (name, text) => {
    const file = path.join(source, name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, text)
  }
  for (const [name, text] of Object.entries(files)) write(name, text)
  const run = (given = source) => quiet(() => convert(given, app, options))
  await run()
  return { source, app, write, run, read: (name) => fs.readFileSync(path.join(app, name), 'utf8'), has: (name) => fs.existsSync(path.join(app, name)) }
}
const html = (body, head = '') => `<!doctype html><html lang="en"><head><title>Page</title>${head}</head>${body.startsWith('<body') ? body : `<body>${body}</body>`}</html>`
const page = async (body, head) => (await project({ 'index.html': html(body, head) })).read('src/pages/index/page.tsx')
const script = (code, handlers = [], notes = []) => behaviorModule([{ file: 'a.js', code, line: 1 }], handlers, (text) => notes.push(text)).code
function start(code, globals = {}) {
  const body = code.replace(/^import .*$/m, '').replace('export function', 'return function')
  const names = Object.keys(globals)
  return new Function(...names, body)(...Object.values(globals))
}

test('attributes, form defaults and inline styles become React ones', async () => {
  const code = await page('<label for="a" class="b" tabindex="0">N</label><input id="a" value="x" readonly maxlength="4"><input type="checkbox" checked><select><option>1</option><option selected>2</option></select><textarea rows="2">hi\nyou</textarea><p style="--gap: 2px; margin-top: 1px">t</p>')
  for (const part of ['htmlFor="a"', 'className="b"', 'tabIndex={0}', 'defaultValue="x"', 'readOnly', 'maxLength={4}', 'defaultChecked', 'defaultValue="2"', "defaultValue={'hi\\nyou'}", "'--gap': '2px'", "marginTop: '1px'", 'as CSSProperties'])
    assert.ok(code.includes(part), part + '\n' + code)
})
test('SVG keeps its case and takes React names', async () => {
  const code = await page('<svg viewBox="0 0 1 1"><path stroke-width="2" d="M0 0"/><use xlink:href="#a"/></svg>')
  for (const part of ['viewBox="0 0 1 1"', 'strokeWidth="2"', 'xlinkHref="#a"']) assert.ok(code.includes(part), code)
})
test('spaces stay between inline tags and go between blocks', async () => {
  const spaced = await page('<p><b>a</b> <i>b</i></p>\n<p><b>c</b><i>d</i></p>')
  assert.match(spaced, /<b>a<\/b> <i>b<\/i>/)
  assert.match(spaced, /<b>c<\/b>\s*<i>d<\/i>/)
  assert.doesNotMatch(spaced, /\{' '\}/)
  const styled = await page('<div><p class="chip">a</p> <p class="chip">b</p></div>', '<style>.chip { display: inline-block }</style>')
  assert.match(styled, /<\/p> <p/)
})
test('repeated items become a list, and values that differ become fields', async () => {
  const code = await page('<ul id="days"><li><b>Mon</b><i>1</i></li><li class="on"><b>Tue</b><i>1</i></li><li><b>Wed</b><i>3</i></li></ul>')
  assert.match(code, /const daysItems = \[/)
  assert.match(code, /daysItems\.map\(\(item\) =>/)
  assert.match(code, /className: 'on'/)
  assert.equal(code.match(/<li/g).length, 1)
})
test('text with braces and entities stays text', async () => {
  const code = await page('<p>{a} &lt;b&gt; &amp;</p>')
  assert.ok(code.includes("{'{a} <b> &'}"), code)
})
test('templates keep their content out of the page', async () => {
  assert.match(await page('<template id="t"><b>x</b></template>'), /dangerouslySetInnerHTML=\{\{ __html: '<b>x<\/b>' \}\}/)
})
test('scripts share names and run in order, with deferred files last', async () => {
  const app = await project({
    'index.html': html('<p id="a"></p><script src="one.js"></script><script>log.push(one)</script>', '<script defer src="late.js"></script>'),
    'one.js': 'const one = 1', 'late.js': '(() => log.push("late"))()',
  })
  const log = []
  start(app.read('src/pages/index/behavior.js'), { log })()
  assert.deepEqual(log, [1, 'late'])
})
test('page listeners and timers stop with the component', async () => {
  const code = script('document.addEventListener("click", f); window.addEventListener("scroll", f, { passive: true }); document.addEventListener("keydown", f, true); box.addEventListener("input", f); setInterval(f, 5); function f() {}')
  assert.match(code, /"click", f, \{ signal: pageSignal \}/)
  assert.match(code, /\{ signal: pageSignal, passive: true \}/)
  assert.match(code, /\{ capture: true, signal: pageSignal \}/)
  assert.match(code, /box\.addEventListener\("input", f\)/)
  assert.match(code, /const \{ setInterval \} = timersUntil\(pageSignal\)/)
})
test('code that waits for loading runs, after the rest of the script', async () => {
  const log = []
  const code = script('document.addEventListener("DOMContentLoaded", () => log.push("ready")); window.onload = () => log.push("load"); log.push(document.readyState)')
  start(code, { log, document: {}, window: {} })()
  await new Promise((resolve) => setTimeout(resolve))
  assert.deepEqual(log, ['loading', 'ready', 'load'])
})
test('inline handlers reach the functions of the script', async () => {
  const window = {}
  const button = {}
  const code = script('let n = 0; function add(by) { n += by; out.push(n) } const draw = () => `<b onclick="add(1)"></b>`', [{ marker: '1', name: 'onclick', code: 'add(2)' }])
  const out = []
  start(code, { window, out, document: { querySelector: () => button } })()
  button.onclick()
  window.add(1)
  assert.deepEqual(out, [2, 3])
})
test('names that were never declared still work in a module', () => {
  assert.match(script('total = 1; total++'), /^let total;$/m)
})
test('unsafe code and missing files are reported with their place', async () => {
  const app = await project({ 'index.html': html('<p>a</p>\n<script src="https://cdn.example/x.js"></script>\n<script>\n\ndocument.write("x")\n</script>\n<script src="gone.js"></script>') })
  const notes = app.read('docs/conversion.md')
  assert.match(notes, /Remote script https:\/\/cdn\.example\/x\.js.*index\.html:2/)
  assert.match(notes, /document\.write.*index\.html:5/)
  assert.match(notes, /Missing script gone\.js/)
})
test('CSS is copied unchanged, in order, with the files it uses', async () => {
  const css = '@font-face { font-family: A; src: url("fonts/a.woff2") }\na { color: red }\n'
  const app = await project({ 'index.html': html('<a>x</a><link rel="stylesheet" href="b.css">', '<link rel="stylesheet" href="a.css"><style>a { top: 0 }</style>'), 'a.css': css, 'b.css': 'b{}', 'fonts/a.woff2': 'font' })
  assert.equal(app.read('src/styles/a.css'), css)
  assert.ok(app.has('src/styles/fonts/a.woff2'))
  const order = [...app.read('src/pages/index/main.tsx').matchAll(/styles\/(.+?)'/g)].map((m) => m[1])
  assert.deepEqual(order, ['a.css', 'index.page.css', 'b.css'])
})
test('markup that several pages share is written once', async () => {
  const header = '<header id="top"><b>a</b><i>b</i><u>c</u><s>d</s></header>'
  const app = await project({ 'index.html': html(header + '<p>1</p>'), 'two.html': html(header + '<p>2</p>') })
  assert.match(app.read('src/components/top.tsx'), /export function Top/)
  for (const name of ['index', 'two']) assert.match(app.read(`src/pages/${name}/page.tsx`), /import \{ Top \} from '@\/components\/top'/)
})
test('a Next page keeps its body attributes, metadata and .html addresses', async () => {
  const app = await project({ 'index.html': html('<body class="a" data-page="b"><a href="sub/two.html#x">go</a></body>'), 'sub/two.html': html('<p>2</p>') }, { to: 'next' })
  const layout = app.read('src/app/(index)/layout.tsx')
  assert.match(layout, /<body className="a" data-page="b">/)
  assert.match(layout, /title: 'Page'/)
  assert.match(app.read('src/app/(index)/page.tsx'), /href="\/sub\/two#x"/)
  assert.ok(app.has('src/app/(sub-two)/sub/two/page.tsx'))
  assert.match(app.read('next.config.ts'), /source: '\/sub\/two\.html'/)
})
test('the apps need nothing beyond their framework', async () => {
  for (const [to, expected] of [['react', ['react', 'react-dom']], ['next', ['next', 'react', 'react-dom']]]) {
    const app = await project({ 'index.html': html('<p>a</p>') }, { to })
    assert.deepEqual(Object.keys(JSON.parse(app.read('package.json')).dependencies), expected)
    assert.ok(!app.has('src/behavior.ts'))
  }
})
test('a second run updates the app, keeps edits and survives a broken script', async () => {
  const app = await project({ 'index.html': html('<p>one</p><script>const a = 1</script>') })
  const file = 'src/pages/index/page.tsx'
  app.write('index.html', html('<p>two</p><script>const a = 1</script>'))
  await app.run()
  assert.match(app.read(file), /two/)
  fs.appendFileSync(path.join(app.app, file), '// mine\n')
  app.write('index.html', html('<p>three</p><script>const a = 1</script>'))
  await app.run()
  assert.match(app.read(file), /two[^]*mine/)
  app.write('index.html', html('<p>four</p><script>const = 1</script>'))
  await assert.rejects(app.run(), /index\.html:1 /)
})
test('one page can be converted alone, and the target is required', async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'nativeport-html-'))
  await assert.rejects(quiet(() => convert(path.join(example, 'index.html'), path.join(work, 'a'))), /--to react or --to next/)
  await assert.rejects(quiet(() => convert(example, path.join(work, 'c'))), /--to react or --to next/)
  const { summary } = await quiet(() => convert(path.join(example, 'index.html'), path.join(work, 'b'), { to: 'react' }))
  assert.equal(summary.pages, 1)
  await assert.rejects(quiet(() => convert(example, path.join(work, 'b'), { to: 'next' })), /is a react app/)
})
test('the comparison notices moved, restyled and missing elements', () => {
  const row = (change = {}) => ({ name: 'p', depth: 1, text: 'a', value: '', box: [0, 0, 10, 10], style: { color: 'red' }, ...change })
  assert.deepEqual(differences([row()], [row({ box: [0.5, 0, 10, 10] })]), [])
  const what = (change) => differences([row()], [row(change)]).map((d) => d.what)
  assert.deepEqual(what({ box: [3, 0, 10, 10] }), ['position'])
  assert.deepEqual(what({ style: { color: 'blue' } }), ['color'])
  assert.deepEqual(what({ text: 'b' }), ['text'])
  assert.deepEqual(differences([row(), row()], [row()]).map((d) => d.what), ['element'])
})
