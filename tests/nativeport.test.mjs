import { run } from '../src/run.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { analyze } from '../src/analyze.js'
import { components } from '../src/components.js'

function fixture(t, entries) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativeport-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  for (const [name, code] of Object.entries(entries)) fs.writeFileSync(path.join(dir, name), code)
  return analyze(dir)
}
test('follows imports through cycles and reexports', (t) => {
  const { files } = fixture(t, {
    'a.js': "export * from './b.js'",
    'b.js': "import './a.js'; import './c.js'",
    'c.js': 'document.title',
  })
  assert.ok(Object.values(files).every((r) => !r.candidate))
})
test('distinguishes shadowed globals from browser calls', (t) => {
  const { files } = fixture(t, {
    'a.js': 'export const name = document => document.title',
    'b.js': 'indexedDB.open()',
  })
  assert.ok(files['a.js'].candidate)
  assert.equal(files['b.js'].issues[0].reason, 'global indexedDB')
})
test('flags external, dynamic and missing imports without failing analysis', (t) => {
  const { files } = fixture(t, { 'a.js': "import 'pkg'; import('./b.js'); import './missing.js'" })
  assert.deepEqual(
    files['a.js'].issues.map((i) => i.reason),
    ['external pkg', 'dynamic import'],
  )
  assert.deepEqual(files['a.js'].blockedBy, ['missing.js'])
})
test('isolates syntax errors and inventories CSS', (t) => {
  const r = fixture(t, { 'bad.js': 'export =', 'a.css': '.title {color:red}' })
  assert.equal(r.files['bad.js'].candidate, false)
  assert.equal(r.styles['a.css'].rules[0].selector, '.title')
})
test('uses a configurable helper and preserves expression references', () => {
  const r = components("h('button',{onclick:save},'Save'); h('input',{}); h('p',{...props})", 'h')
  assert.match(r.output, /props.onPress/)
  assert.equal(r.converted[0].inputs.onPress, 'save')
  assert.equal(r.skipped.length, 1)
})

import { stylesheets } from '../src/styles.js'
import { mount, loadDraft } from './render-test.mjs'

test('converts CSS lengths, shorthand, color and flex while reporting omissions', () => {
  const css = stylesheets({
    'site.css':
      '.card { padding: 1rem 4px; color: #123; flex-direction: row; width:50%; transform:scale(1) } .card:hover{color:red}',
  })
  assert.deepEqual(css.styles.card, {
    paddingTop: 16,
    paddingBottom: 16,
    paddingLeft: 4,
    paddingRight: 4,
    color: '#123',
    flexDirection: 'row',
    width: '50%',
  })
  assert.equal(css.skipped.length, 2)
})
test('renders static nested children, conditional content, styles and presses', () => {
  const r = components(
    "h('div',{},h('button',{onclick:save,className:'action'},ok?h('span',{},'Save'):'Wait'))",
    'h',
  )
  const root = r.converted[0]
  const props = Object.fromEntries(
    Object.entries(root.inputs).map(([key, value]) => [
      key,
      value === 'save' ? () => pressed++ : true,
    ]),
  )
  let pressed = 0
  const view = mount(loadDraft(r.output, { action: { padding: 3 } })[root.name], props)
  assert.match(view.json(), /Save/)
  assert.match(view.json(), /padding/)
  view.fire('Pressable', 'onPress')
  assert.equal(pressed, 1)
  view.close()
})
test('repeated presses and input events update nested state', () => {
  const r = components(
    `const panel=()=>{
    let count=0
    const label=h('span',{},'Start')
    return h('div',{}, label,h('button',{onclick:()=>label.replaceChildren(++count)},'Add'),
      h('input',{oninput:e=>label.replaceChildren(e.target.value)}))
  }`,
    'h',
  )
  const view = mount(loadDraft(r.output)[r.factories[0].name])
  view.fire('Pressable', 'onPress')
  view.fire('Pressable', 'onPress')
  assert.match(view.json(), /"2"/)
  view.fire('TextInput', 'onChangeText', 'Updated')
  assert.match(view.json(), /Updated/)
  view.close()
})
test('distinguishes empty and deferred nodes and renders replacement spreads', () => {
  const r = components(
    "const a=h('div',{}); h('p',{},''); a.replaceChildren(...items,h('span',{},'End'))",
    'h',
  )
  assert.deepEqual(
    r.empty.map((x) => x.status),
    ['deferred', 'empty'],
  )
  const view = mount(loadDraft(r.output)[r.replacements[0].name], { items: ['First', 'Next'] })
  assert.match(view.json(), /First.*Next.*End/)
  view.close()
})
test('show handles conditional updates and clearing', () => {
  const r = components(
    `function list(){const element=h('div',{})
    return {element,show(values){if (!values.length) return element.replaceChildren()
      element.replaceChildren(...values.map(v=>h('p',{},v)))}}}`,
    'h',
  )
  const view = mount(loadDraft(r.output)[r.factories[0].name], { showArgs: [['First']] })
  assert.match(view.json(), /First/)
  view.update({ showArgs: [[]] })
  assert.doesNotMatch(view.json(), /First/)
  view.close()
})
test('click listeners update textContent and retain closure state', () => {
  const r = components(
    `function counter(){
    let n=0
    const value=h('span',{})
    value.textContent='Ready'
    const button=h('button',{},'Add')
    button.addEventListener('click',()=>{value.textContent=++n})
    return h('div',{},button,value)
  }`,
    'h',
  )
  assert.equal(r.empty[0].status, 'deferred')
  const view = mount(loadDraft(r.output)[r.factories[0].name])
  assert.match(view.json(), /Ready/)
  view.fire('Pressable', 'onPress')
  assert.match(view.json(), /"1"/)
  view.close()
})

test('named direct views remove mutation and preserve sibling order across branches', () => {
  const result = components(
    `function overview(){
    const element=h('section',{})
    return {element,show(records){
      if (!records.length) return element.replaceChildren('Empty')
      element.replaceChildren('Start', ...records, 'End')
    }}
  }`,
    'h',
    './runtime.js',
    'Weight',
  )
  assert.equal(result.factories[0].name, 'WeightOverview')
  assert.doesNotMatch(result.output, /useFactory|replaceChildren|buildWeight|nativePortArgs/)
  assert.equal(result.replacements.length, 0)
  const v = mount(loadDraft(result.output).WeightOverview, { showArgs: [[]] })
  assert.match(v.json(), /Empty/)
  v.update({ showArgs: [['First', 'Second']] })
  assert.match(v.json(), /Start.*First.*Second.*End/)
  v.close()
})
test('keeps intermediate mutations in the runtime when later work depends on them', () => {
  const result = components(
    `function view(){
    const element=h('div',{})
    return {element,show(){element.replaceChildren('First');element.replaceChildren('Last')}}
  }`,
    'h',
  )
  assert.equal(result.factories[0].kind, 'runtime')
  const v = mount(loadDraft(result.output)[result.factories[0].name])
  assert.match(v.json(), /Last/)
  v.close()
})
test('deduplicates complete expressions and omits inlined children', () => {
  const result = components(
    "h('div',{},h('p',{},title));h('div',{},h('p',{},title));h('div',{},other)",
    'h',
  )
  assert.equal(result.converted.length, 2)
  assert.equal(result.reused[0].name, result.converted[0].name)
  assert.notEqual(result.converted[0].name, result.converted[1].name)
  assert.doesNotMatch(result.output, /useFactory|Element\d/)
})
import { styleModule } from '../src/styles.js'
test('identical style shapes share one definition without losing class names', () => {
  const sheet = styleModule({
    one: { width: 5, color: 'red' },
    two: { color: 'red', width: 5 },
    three: { width: 6 },
  })
  assert.equal(sheet.shared, 1)
  assert.match(sheet.code, /"two":styles\["one"\]/)
  assert.match(sheet.code, /"three":\{"width":6\}/)
})
test('simple labels use native JSX and only the styles they need', () => {
  const r = components("h('p',{className:'title'},title)", 'h')
  assert.match(r.output, /<Text style=/)
  assert.doesNotMatch(r.output, /runtime|useFactory/)
  const view = mount(loadDraft(r.output, { title: { color: 'red' } })[r.converted[0].name], {
    title: 'Hello',
  })
  assert.match(view.json(), /red.*Hello/)
  view.close()
})
import { linkViews } from '../src/link.js'
test('links named imports and skips browser-only declarations in mixed files', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativeport-links-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const files = {
    'model.js': 'export const twice=n=>n*2;export const bad=()=>document.title',
    'page.js':
      "import {twice as size,bad} from './model.js'; const title=x=>size(x);function panel(){const element=h('div',{});return {element,show(x){element.replaceChildren(title(x),bad())}}}",
  }
  for (const [name, code] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), code)
  const report = analyze(dir).files
  report['page.js'].elements = components(files['page.js'], 'h')
  const { modules, screens } = linkViews(dir, report, 'h')
  const view = report['page.js'].elements.factories[0]
  assert.deepEqual(view.linked, ['title'])
  assert.deepEqual(view.required, ['bad'])
  assert.doesNotMatch(modules['model.js'], /document/)
  assert.match(screens['page.js.jsx'], /linked/)
})
test('theme tokens, font shorthand, grid and SVG descendants', () => {
  const sources = {
    'style.css':
      ':root{--ink:light-dark(#222222,#ffffff);--body:500 1rem/1.5 "Sample",sans-serif} .value{color:var(--ink);font:var(--body)} .chart .dot{fill:var(--ink);stroke-width:2} .days{grid-template-columns:4rem repeat(7, minmax(0, 1fr))}',
  }
  const dark = stylesheets(sources, true)
  assert.equal(dark.styles.value.lineHeight, 24)
  assert.equal(dark.styles.value.color, '#ffffff')
  assert.equal(dark.selectors['.chart .dot'].strokeWidth, 2)
  assert.equal(stylesheets(sources).selectors['.chart .dot'].fill, '#222222')
  assert.equal(dark.styles.days.gridColumns, 7)
})
test('native form submission, dialog dismissal and decimal keyboard', () => {
  const result = components(
    "h('dialog',{open:true,onclose:close},h('form',{onsubmit:save},h('input',{type:'number'}),h('button',{type:'submit'},'Save')))",
    'h',
  )
  const root = result.converted[0]
  let saved = false,
    closed = false
  const props = Object.fromEntries(
    Object.entries(root.inputs).map(([key, id]) => [
      key,
      id === 'close' ? () => (closed = true) : () => (saved = true),
    ]),
  )
  const view = mount(loadDraft(result.output)[root.name], props)
  assert.match(view.json(), /decimal-pad/)
  view.fire('Pressable', 'onPress')
  view.fire('Modal', 'onRequestClose')
  assert.ok(saved && closed)
  view.close()
})
test('resolves relative unit typography even when the parent rule comes later', () => {
  const css = stylesheets({
    css: ':is(.reading, .timer) .unit{font-size:0.45em} .reading{font-size:40px} .timer{font-size:60px}',
  })
  assert.equal(css.selectors['.reading .unit'].fontSize, 18)
  assert.equal(css.selectors['.timer .unit'].fontSize, 27)
})
import { comparePixels } from '../examples/anemoly/viewer/diff.js'
test('visual comparison tolerates small color changes and locates the busiest band', () => {
  const a = new Uint8ClampedArray(81 * 4)
  const b = a.slice()
  b[0] = 24
  assert.equal(comparePixels(a, b, 1).changed, 0)
  const c = a.slice()
  c[322] = 25
  assert.deepEqual(comparePixels(a, c, 1), { changed: 1, height: 81, percent: 1.235, top: 80 })
  assert.throws(() => comparePixels(a, c, 2))
})
import { exportExpo } from '../src/expo.js'
test('Expo export follows static imports and protects existing output', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativeport-expo-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const entry = path.join(root, 'App.jsx'),
    out = path.join(root, 'output')
  fs.writeFileSync(entry, "export {default} from 'native-output/screen.jsx'")
  fs.writeFileSync(
    path.join(root, 'screen.jsx'),
    "import './state.js'; export default function Screen(){return null}",
  )
  fs.writeFileSync(path.join(root, 'state.js'), 'export const value = 1')
  exportExpo(root, out, entry)
  assert.match(
    fs.readFileSync(path.join(out, 'src/App.jsx'), 'utf8'),
    /\.\.\/generated\/screen.jsx/,
  )
  assert.deepEqual(fs.readdirSync(path.join(out, 'generated')).sort(), ['screen.jsx', 'state.js'])
  assert.throws(() => exportExpo(root, out, entry), { code: 'EEXIST' })
  for (const code of ["import 'other'", "import('./state.js')", "require('./state.js')"]) {
    fs.writeFileSync(entry, code)
    assert.throws(
      () => exportExpo(root, out + '2', entry),
      /Unsupported Expo dependency|Use static imports/,
    )
    assert.ok(!fs.existsSync(out + '2'))
  }
})
test('bundled demo exports a linked view with runnable sample props', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativeport-demo-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const out = path.join(root, 'gallery')
  await run(['batch', 'examples/hello/web', out, 'el', 'examples/hello/samples.js'])
  const { views } = JSON.parse(fs.readFileSync(path.join(out, 'batch.json')))
  assert.equal(views.length, 1)
  const [view] = views
  assert.deepEqual(view.linked, ['greeting'])
  assert.deepEqual(view.required, [])
  const { default: samples } = await import('../examples/hello/samples.js')
  const { greeting } = await import('../examples/hello/web/message.js')
  const read = (file) => fs.readFileSync(path.join(out, 'expo/generated/drafts', file), 'utf8')
  const component = loadDraft(read('home.js.jsx'), {}, read('runtime.js'))[view.name]
  const result = mount(component, { ...samples[view.id], dependencies: { greeting } })
  assert.match(result.json(), /Hello, Ada!/)
  result.close()
})
import { inventory, batch } from '../src/batch/build.js'
test('batch keeps same-named components distinct and exports each source once', (t) => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'nativeport-batch-'))
  t.after(() => fs.rmSync(out, { recursive: true, force: true }))
  fs.mkdirSync(path.join(out, 'screens'))
  const files = { 'core.js': {} }
  for (const name of ['one.js', 'two.js']) {
    files[name] = {
      elements: { factories: [{ name: 'Heading', line: 2, linked: [], required: ['title'] }] },
    }
    fs.writeFileSync(
      path.join(out, 'screens', name + '.jsx'),
      'export function Heading(){return null}',
    )
  }
  batch(out, { files })
  const read = (file) => fs.readFileSync(path.join(out, file), 'utf8')
  const { modules, views } = JSON.parse(read('batch.json'))
  assert.equal(modules, 2)
  assert.deepEqual(
    views.map((v) => v.id),
    ['one.js#Heading', 'two.js#Heading'],
  )
  assert.match(read('expo/src/views.js'), /Heading as Screen1/)
  assert.equal(JSON.parse(read('expo/app.json')).expo.android.package, 'dev.nativeport.batch')
  assert.equal(read('expo/src/samples.js').trim(), 'export default {}')
  assert.throws(() => batch(out, { files }), { code: 'EEXIST' })
})
test('batch lists only view factories and retains manual work', () => {
  assert.deepEqual(inventory({ files: { 'leaf.js': { elements: { factories: [] } } } }), [])
  const original = {
    files: {
      'weight.js': {
        elements: { factories: [{ name: 'WeightOverview', required: ['findingLink'] }] },
      },
    },
    summary: { factories: 1, required: 1 },
  }
  const list = inventory(original)
  assert.equal(list.length, original.summary.factories)
  assert.equal(list.flatMap((v) => v.required).length, original.summary.required)
  assert.deepEqual(list.find((v) => v.name === 'WeightOverview').required, ['findingLink'])
})
test('runtime respects dynamic hidden flags and lays table cells out in rows', () => {
  const { Example } = loadDraft(`
 import {element as el,display} from './runtime.js'
 export function Example(){
 const message=el('p',{},'Hidden message')
 message.hidden=true
 return display(el('div',{},message,el('tr',{},el('th',{},'Item'),el('td',{},'Count'))))
 }`)
  const view = mount(Example)
  const tree = JSON.parse(view.json())
  assert.equal(tree.children.length, 1)
  const row = tree.children[0]
  assert.equal(row.props.style.flexDirection, 'row')
  assert.deepEqual(
    row.children.map((cell) => cell.props.style.flex),
    [1, 1],
  )
  view.close()
})
test('timer labels keep percentage positioning and scoped colors', () => {
  const { selectors } = stylesheets({
    's.css':
      ':root{--label:#111111}.timer{--label:#eeeeee}.caption{color:var(--label)}.timer :is(button.main, .button){color:#123456}',
  })
  assert.equal(selectors['.timer .caption'].color, '#eeeeee')
  assert.equal(selectors['.timer button.main'].color, '#123456')
  const { Example } = loadDraft(`
 import {element as el,display} from './runtime.js'
 export function Example(){return display(el('span',{style:'left: 75%; translate: -75%'},'3h'))}`)
  const view = mount(Example)
  const style = JSON.parse(view.json()).props.style
  assert.equal(style.left, '75%')
  assert.equal(style.transform[0].translateX, '-75%')
  view.close()
})
