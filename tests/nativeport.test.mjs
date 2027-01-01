import { convert, diff } from '../src/run.js'
import { layoutFor, importPath } from '../src/layout.js'
import { findHelper } from '../src/helper.js'
import { serveFolder, siteFolder } from '../src/preview.js'
import test from 'node:test'
import { act } from 'react'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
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
  const r = components("h('button',{onclick:save},'Save'); h('input',{}); h('p',{...props},'x')", 'h')
  assert.match(r.output, /props.onPress/)
  assert.equal(r.converted[0].inputs.onPress, 'save')
  assert.equal(r.skipped.length, 0)
  assert.match(r.output, /\.\.\.\(props\.\w+ \?\? \{\}\)/)
})

import { stylesheets } from '../src/styles.js'
import { mount, loadDraft } from './render-test.mjs'

test('converts CSS lengths, shorthand, color and flex while reporting omissions', () => {
  const css = stylesheets({
    'site.css':
      '.card { padding: 1rem 4px; color: #123; flex-direction: row; width:50%; mask:url(x) } .card:hover{color:red}',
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
  const view = mount(loadDraft(r.output, '.action { padding: 3px }')[root.name], props)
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
  const { modules } = linkViews(dir, report, 'h', layoutFor(report).places)
  const view = report['page.js'].elements.factories[0]
  assert.deepEqual(view.linked, ['title'])
  assert.deepEqual(view.required, ['bad'])
  assert.doesNotMatch(modules['model.js'], /document/)
  const linked = new Map([[view.name, view.linked]])
  const { viewCode } = components(files['page.js'], 'h', '@/dom', '', { linked })
  assert.match(viewCode, /title=helpers\.title,bad/)
  assert.match(viewCode, /from '\.\/helpers'/)
})
test('keeps plain logic that is blocked by one import, with its setup statements and tests', async (t) => {
  const { web, app, read, inApp } = workspace(t, 'hello')
  const write = (name, code) => fs.writeFileSync(path.join(web, name), code)
  write('store.js', "export const idOf = (n) => 'id-' + n\nexport const open = () => indexedDB.open('x')")
  write('names.js', "import { idOf, open } from './store.js'\nconst known = new Map()\nfor (const n of ['a', 'b']) known.set(idOf(n), n)\nexport const isKnown = (id) => known.has(id)\nexport const load = () => open()")
  write('names.test.mjs', "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { isKnown } from './names.js'\ntest('known', () => assert.ok(isKnown('id-b')))")
  write('load.test.mjs', "import { load } from './names.js'\nload()")
  await convert(web, app)
  assert.match(read('src/utils/names.ts'), /^for \(const n/m)
  assert.doesNotMatch(read('src/utils/store.ts') + read('src/utils/names.ts'), /indexedDB|load/)
  assert.match(read('docs/conversion.md'), /names\.js .*Not converted: load/)
  assert.ok(!fs.existsSync(inApp('tests/load.test.mjs')))
  const { isKnown } = await import(pathToFileURL(inApp('src/utils/names.ts')))
  assert.deepEqual([isKnown('id-b'), isKnown('id-c')], [true, false])
  assert.match(read('tests/names.test.mjs'), /src\/utils\/names\.ts/)
})
test('theme tokens, font shorthand, grid and SVG descendants', () => {
  const sources = {
    'style.css':
      ':root{--ink:light-dark(#222222,#ffffff);--body:500 1rem/1.5 "Sample",sans-serif} .value{color:var(--ink);font:var(--body)} .chart .dot{fill:var(--ink);stroke-width:2} .days{grid-template-columns:4rem repeat(7, minmax(0, 1fr))}',
  }
  const dark = stylesheets(sources, true)
  assert.equal(dark.styles.value.lineHeight, 24)
  assert.equal(dark.styles.value.color, '#ffffff')
  assert.deepEqual(dark.rules[1].style, { fill: '#ffffff', strokeWidth: 2 })
  assert.equal(stylesheets(sources).rules[1].style.fill, '#222222')
  assert.equal(dark.rules[2].style.grid.length, 8)
})
test('an automatic SVG size never reaches the native view, which only accepts numbers', () => {
  const { output } = components("function chart(){return h('svg',{viewBox:'0 0 100 50'},h('path',{d:'M0 0'}))}", 'h')
  for (const css of ['svg{height:auto}', 'svg{width:100%;height:auto}', 'svg{width:40px;height:20px}']) {
    const { Chart } = loadDraft(output, css)
    const [{ props }] = mount(Chart).find('Svg')
    assert.doesNotMatch(JSON.stringify([props.width, props.height, props.style]), /auto/)
    assert.equal(props.style.aspectRatio, css.includes('20px') ? undefined : 2)
    assert.equal(props.width, css.includes('40px') ? 40 : '100%')
  }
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
test('keeps themed borders, flex sizing and automatic margins', () => {
  const source = {
    'x.css':
      ':root{--edge:light-dark(#123,#abc)}.field{flex:1 1 8rem;margin:0 auto;border:1px solid var(--edge)}.icon{flex:none;border:0}.row{border-bottom:2px solid blue;flex-basis:100%}.bad{border:var(--missing);grid-template-columns:subgrid}',
  }
  const { styles, skipped } = stylesheets(source, true)
  assert.equal(styles.field.borderColor, '#abc')
  assert.equal(stylesheets(source).styles.field.borderColor, '#123')
  assert.equal(styles.field.flexBasis, 128)
  assert.equal(styles.field.marginLeft, 'auto')
  assert.deepEqual(styles.icon, { flexGrow: 0, flexShrink: 0, flexBasis: 'auto', borderWidth: 0 })
  assert.deepEqual(styles.row, {
    borderBottomWidth: 2,
    borderBottomColor: 'blue',
    flexBasis: '100%',
  })
  assert.equal(skipped.length, 2)
})
test('applies compound selectors and keeps equal grid cells on partial rows', () => {
  const { Example } = loadDraft(
    `
    import {element,display} from './runtime.js'
    export function Example(){return display(element('div',{className:'initials options'},'A',false,null,'B','C'))}
  `,
    '.options{display:grid;gap:4px}.options.initials{grid-template-columns:repeat(2,minmax(0,1fr))}',
  )
  const view = mount(Example)
  const rows = JSON.parse(view.json()).children
  assert.equal(rows.length, 2)
  assert.equal(rows[0].props.style.columnGap, 4)
  assert.equal(rows[1].children.length, 2)
  assert.equal(rows[1].children[0].children[0].children[0], 'C')
  view.close()
})

// Renders markup built with the element helper `el` and returns the mounted view.
function render(markup, css, options) {
  const { Example } = loadDraft(
    `import {element as el,display} from './runtime.js'
    export function Example(){return display(${markup})}`,
    css,
    options,
  )
  return mount(Example)
}
test('specificity, source order, !important and inheritance decide the style', () => {
  const css = `
    #save{color:#010101} button.main{color:#020202} .main{color:#030303} button{color:#040404}
    .card{color:#050505;font-size:20px;line-height:1.5} .note{font-size:.5em}
    .late{opacity:.2} .late.late{opacity:.4} .now{opacity:1 !important}`
  const button = render("el('button',{id:'save',className:'main'},'Save')", css)
  assert.equal(button.find('Text')[0].props.style.color, '#010101')
  const nested = render("el('div',{className:'card'},el('p',{className:'note late now'},'Hi'))", css)
  const { style } = nested.find('Text')[0].props
  assert.deepEqual(
    [style.color, style.fontSize, style.lineHeight, style.opacity],
    ['#050505', 10, 15, 1],
  )
})
test('attribute, state, structural and relational selectors match', () => {
  const css = `
    button[aria-pressed="true"]{background:#111111}
    .row:has(> .urgent){background:#222222} .row:not(:first-child){margin-top:7px}
    li:nth-child(2n+1){opacity:.5} h2 + p{color:#333333} .x::before{content:""} .x:hover{color:red}`
  const pressed = render("el('button',{'aria-pressed':'true'},'All')", css)
  assert.equal(pressed.tree().props.style.backgroundColor, '#111111')
  const rows = render(
    "el('div',{},el('div',{className:'row'},'a'),el('div',{className:'row'},el('i',{className:'urgent'},'b')))",
    css,
  ).tree().children
  assert.equal(rows[0].props.style.marginTop, undefined)
  assert.equal(rows[1].props.style.marginTop, 7)
  assert.equal(rows[1].props.style.backgroundColor, '#222222')
  const list = render("el('ul',{},el('li',{},'1'),el('li',{},'2'),el('li',{},'3'))", css)
  assert.deepEqual(list.tree().children.map((c) => c.props.style.opacity), [0.5, undefined, 0.5])
  assert.equal(stylesheets({ css }).skipped.length, 2)
})
test('width queries, dark mode queries, nesting and scoped tokens apply', () => {
  const css = `:root{--ink:#111111}@media (prefers-color-scheme: dark){:root{--ink:#eeeeee}}
    .a{color:var(--ink);& .b{opacity:.5}} @media (width < 30rem){.a{padding:calc(1rem + 2px)}}
    .live{--ink:#abcdef}`
  const markup = "el('p',{className:'a'},'x')"
  const style = (options) => render(markup, css, options).tree().props.style
  assert.equal(style({}).paddingTop, 18)
  assert.equal(style({ width: 900 }).paddingTop, undefined)
  assert.equal(style({ scheme: 'dark' }).color, '#eeeeee')
  const live = render("el('div',{className:'live'},el('p',{className:'a'},el('b',{className:'b'},'x')))", css)
  assert.equal(live.find('Text')[0].props.style.color, '#abcdef')
  assert.equal(live.find('Text')[1].props.style.opacity, 0.5)
})
test('handlers read and write live nodes, including select, checkbox and delegated clicks', () => {
  const r = components(
    `function form(save){
      const name=h('input',{type:'text',maxLength:20,'aria-label':'Name'})
      const kind=h('select',{},h('option',{value:'a'},'First'),h('option',{value:'b'},'Second'))
      const agree=h('input',{type:'checkbox'})
      const list=h('ul',{role:'list'})
      list.addEventListener('click',e=>e.target.closest('li').remove())
      return h('form',{onsubmit(e){},onreset:null},name,kind,agree,list)
    }`.replace('onsubmit(e){},onreset:null', `onsubmit:e=>{
      e.preventDefault()
      save(name.value,kind.value,agree.checked)
      list.append(h('li',{className:'item'},h('button',{type:'button'},name.value)))
      list.dataset.count=list.children.length
      name.value=''
    }`),
    'h',
  )
  assert.deepEqual([r.skipped.length, r.factorySkips.length], [0, 0])
  let saved
  const view = mount(loadDraft(r.output)[r.factories[0].name], {
    args: [(...values) => (saved = values)],
  })
  view.fire('TextInput', 'onChangeText', 'Ada')
  assert.equal(view.find('TextInput')[0].props.maxLength, 20)
  view.fire('Switch', 'onValueChange', true)
  const press = (props) => props.onPress()
  act(() => press(view.find('Pressable').find((p) => p.props.accessibilityRole === 'menuitem' && /Second/.test(textOf(p))).props))
  view.fire('TextInput', 'onSubmitEditing')
  assert.deepEqual(saved, ['Ada', 'b', true])
  assert.equal(view.find('TextInput')[0].props.value, '')
  const added = () => view.find('Pressable').filter((p) => textOf(p) === 'Ada')
  assert.equal(added().length, 1)
  act(() => press(added()[0].props))
  assert.equal(added().length, 0)
  view.close()
})
const textOf = (item) => (typeof item === 'string' ? item : item.children.map(textOf).join(''))
test('inline style strings, long rows and line breaks lay out natively', () => {
  const bar = render("el('span',{style:'left: 75%; translate: -75%; position: absolute'},'3h')", '')
  assert.equal(bar.tree().props.style.left, '75%')
  assert.deepEqual(bar.tree().props.style.transform[0], { translateX: '-75%' })
  const row = render("el('div',{className:'r'},el('span',{},'Long'),el('b',{className:'n'},'1'))", '.r{display:flex}.n{flex:none}')
  assert.deepEqual(row.tree().children.map((c) => c.props.style.flexShrink), [1, 0])
  assert.equal(textOf(render("el('p',{},'a',el('br'),'b')", '').tree()), 'a\nb')
})
test('reports lost behavior instead of dropping the element', () => {
  const r = components("h('div',{onpointermove:drag},h('input',{type:'date'}));h('canvas',{})", 'h')
  assert.equal(r.converted.length, 1)
  assert.deepEqual(r.losses.map((l) => l.reason), ['event pointermove', 'date input shown as a text field'])
  assert.deepEqual(r.skipped.map((l) => l.reason), ['tag canvas'])
})
test('links mutually recursive helpers and changing module state', (t) => {
  const code =
    'let open=0;const even=n=>n?odd(n-1):true;const odd=n=>n?even(n-1):false;const toggle=()=>{open++};function panel(){return h("button",{onclick:toggle},even(2),open)}'
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativeport-cycle-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.writeFileSync(path.join(dir, 'page.js'), code)
  const files = analyze(dir).files
  files['page.js'].elements = components(code, 'h')
  const { modules } = linkViews(dir, files, 'h', layoutFor(files).places)
  assert.deepEqual(files['page.js'].elements.factories[0].required, [])
  assert.match(modules['page.js'], /export let open/)
})

// Copies a sample web project so that a test can change it.
function workspace(t, example) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativeport-app-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const web = path.join(root, 'web')
  fs.cpSync(path.join('examples', example, 'web'), web, { recursive: true })
  const app = path.join(root, 'my-app')
  const inApp = (file) => path.join(app, file)
  const read = (file) => fs.readFileSync(inApp(file), 'utf8')
  return { root, web, app, inApp, read }
}
const filesIn = (dir) =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.relative(dir, path.join(e.parentPath, e.name)).replaceAll('\\', '/'))

test('convert creates an Expo Router project with TypeScript names and @ imports', async (t) => {
  const { web, app, read } = workspace(t, 'hello')
  fs.writeFileSync(path.join(web, 'a.ttf'), 'font')
  fs.appendFileSync(path.join(web, 'style.css'), '@font-face{font-family:"A";src:url(a.ttf)}@font-face{font-family:B;src:url(b.woff2)}')
  fs.mkdirSync(path.join(web, 'tests'))
  fs.writeFileSync(path.join(web, 'tests/message.test.mjs'), "import test from 'node:test'\nimport {greeting} from '../message.js'\ntest('x',()=>greeting('a'))")
  await convert(web, app, { samples: 'examples/hello/samples.ts' })
  const files = filesIn(app)
  for (const name of ['src/app/_layout.tsx', 'src/app/home.tsx', 'src/screens/home/index.tsx', 'src/screens/home/helpers.ts', 'src/utils/message.ts', 'src/dom/index.ts', 'src/theme.ts', 'assets/fonts/a.ttf', 'docs/conversion.md', 'tsconfig.json'])
    assert.ok(files.includes(name), name)
  assert.deepEqual(files.filter((f) => /\.jsx?$/.test(f)), [])
  assert.deepEqual(files.filter((f) => /nativeport|generated|draft|binding/i.test(f)), [])
  assert.doesNotMatch(files.map((f) => read(f)).join(''), /nativeport/i)
  assert.match(read('src/screens/home/helpers.ts'), /from '@\/utils\/message'/)
  assert.match(read('tests/message.test.mjs'), /'\.\.\/src\/utils\/message\.ts'/)
  assert.match(read('src/fonts.ts'), /A: require\('\.\.\/assets\/fonts\/a\.ttf'\)/)
  assert.match(read('src/samples.ts'), /showArgs: \['Ada'\]/)
  assert.match(read('docs/conversion.md'), /@font-face B needs a local TTF/)
  assert.equal(JSON.parse(read('package.json')).main, 'expo-router/entry')
})
test('converting again updates the app and never overwrites edits', async (t) => {
  const { web, app, inApp, read } = workspace(t, 'hello')
  await convert(web, app)
  const again = await convert(web, app)
  assert.deepEqual([again.plan.add, again.plan.update, again.plan.conflict], [[], [], []])
  // Git may check files out with Windows line endings. That is not an edit.
  fs.writeFileSync(inApp('src/theme.ts'), read('src/theme.ts').replaceAll('\n', '\r\n'))
  fs.writeFileSync(inApp('src/app/index.tsx'), 'my home')
  fs.writeFileSync(inApp('src/screens/home/index.tsx'), 'my screen')
  fs.writeFileSync(inApp('src/mine.ts'), 'mine')
  fs.rmSync(inApp('src/app/home.tsx'))
  assert.deepEqual((await diff(web, app)).conflict, [])

  const source = path.join(web, 'home.js')
  fs.writeFileSync(source, fs.readFileSync(source, 'utf8').replace("'h2'", "'h3'"))
  fs.appendFileSync(path.join(web, 'style.css'), '.title{margin:1px}')
  fs.writeFileSync(path.join(web, 'extra.js'), 'export const extra = 1')
  const planned = await diff(web, app)
  assert.deepEqual(planned.add, ['src/utils/extra.ts'])
  assert.deepEqual(planned.conflict, ['src/screens/home/index.tsx'])
  assert.ok(planned.update.includes('src/theme.ts'))
  assert.ok(!fs.existsSync(inApp('src/utils/extra.ts')), 'diff must not write')

  await convert(web, app)
  assert.equal(read('src/screens/home/index.tsx'), 'my screen')
  assert.equal(read('src/app/index.tsx'), 'my home')
  assert.equal((await diff(web, app)).conflict.length, 1, 'the conflict stays until it is resolved')
  fs.rmSync(path.join(web, 'extra.js'))
  fs.rmSync(inApp('src/screens/home/index.tsx'))
  await convert(web, app)
  assert.ok(!fs.existsSync(inApp('src/utils/extra.ts')))
  assert.match(read('src/screens/home/index.tsx'), /h3/)
  assert.equal(read('src/mine.ts'), 'mine')
  assert.ok(!fs.existsSync(inApp('src/app/home.tsx')), 'a deleted starting file stays deleted')
})
test('a source file with a mistake leaves the app unchanged', async (t) => {
  const { web, app, inApp, read } = workspace(t, 'hello')
  await convert(web, app)
  const before = read('docs/conversion.json')
  fs.writeFileSync(path.join(web, 'home.js'), 'export const broken = {')
  await assert.rejects(convert(web, app), /home\.js/)
  assert.ok(fs.existsSync(inApp('src/screens/home/index.tsx')))
  assert.equal(read('docs/conversion.json'), before)
})
test('a new app skips unreadable files and can still be updated', async (t) => {
  const { web, app } = workspace(t, 'hello')
  fs.writeFileSync(path.join(web, 'old.js'), 'export const broken = {')
  await convert(web, app)
  assert.deepEqual((await convert(web, app)).plan.remove, [])
})
test('convert refuses folders it did not create and folders inside the source', async (t) => {
  const { web, app } = workspace(t, 'hello')
  fs.mkdirSync(app)
  fs.writeFileSync(path.join(app, 'notes.txt'), 'keep')
  await assert.rejects(convert(web, app), /did not create/)
  assert.deepEqual(fs.readdirSync(app), ['notes.txt'])
  await assert.rejects(convert(web, path.join(web, 'app')), /outside the source/)
})
test('layout sorts modules into screens, components and utils without collisions', () => {
  const view = { factories: [{}], converted: [], replacements: [] }
  const files = {
    'app/weightpage.js': { imports: ['app/ui.js', 'app/weight.js'], elements: view },
    'app/weight.js': { imports: [], elements: view },
    'app/ui.js': { imports: [], elements: { ...view, converted: [{}] } },
    'app/units.js': { imports: [], candidate: true },
    'app/index.js': { imports: ['app/weightpage.js'], elements: view },
    'app/pages/weight.js': { imports: ['app/units.js'], elements: view },
    'tests/units.test.mjs': { imports: ['app/units.js'], test: true },
  }
  const { places, testPlace } = layoutFor(files)
  const at = (file) => places.get(file).folder ?? places.get(file).helpers
  assert.equal(at('app/weightpage.js'), 'src/screens/weight')
  assert.equal(at('app/pages/weight.js'), 'src/screens/weight-2')
  assert.equal(at('app/weight.js'), 'src/components/weight')
  assert.equal(places.get('app/ui.js').pieces, 'src/components/ui/pieces.tsx')
  assert.equal(at('app/units.js'), 'src/utils/units.ts')
  assert.equal(at('app/index.js'), 'src/screens/home')
  assert.equal(testPlace('tests/units.test.mjs'), 'tests/units.test.mjs')
  assert.equal(importPath('src/utils/a.ts', 'src/utils/b.ts'), './b.ts')
  assert.equal(importPath('src/screens/a/index.tsx', 'src/components/b/index.tsx'), '@/components/b')
})
test('finds the element helper and asks when two are equally likely', (t) => {
  const find = (entries) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativeport-helper-'))
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
    for (const [name, code] of Object.entries(entries)) fs.writeFileSync(path.join(dir, name), code)
    return findHelper(dir, analyze(dir).files)
  }
  const make = (name) => `export const ${name}=(tag,props)=>{const n=document.createElement(tag);return n};`
  const uses = "byId('main');byId('form');byId('nav');make('div',{});make('p',{})"
  assert.equal(find({ 'a.js': make('make'), 'b.js': uses }).name, 'make')
  assert.equal(find({ 'a.js': make('one') + make('two') + "one('p',{});two('p',{})" }).name, undefined)
})
test('preview serves the site folder and nothing outside it', async (t) => {
  const { web, root } = workspace(t, 'hello')
  fs.mkdirSync(path.join(web, 'public'))
  fs.writeFileSync(path.join(web, 'public/index.html'), 'original')
  fs.writeFileSync(path.join(web, 'public/.env'), 'secret')
  fs.writeFileSync(path.join(root, 'private.txt'), 'private')
  const { server, url } = await serveFolder(siteFolder(web))
  t.after(() => server.close())
  const get = async (p) => (await fetch(url + p)).status
  assert.equal(await (await fetch(url + '/')).text(), 'original')
  assert.deepEqual(await Promise.all(['/.env', '/..%2f..%2fprivate.txt', '/none'].map(get)), [404, 404, 404])
})
