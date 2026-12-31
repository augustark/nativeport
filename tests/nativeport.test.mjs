import { run } from '../src/run.js'
import test from 'node:test'
import { act } from 'react'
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
  assert.deepEqual(dark.rules[1].style, { fill: '#ffffff', strokeWidth: 2 })
  assert.equal(stylesheets(sources).rules[1].style.fill, '#222222')
  assert.equal(dark.rules[2].style.grid.length, 8)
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
  const component = loadDraft(read('home.js.jsx'), '', { runtime: read('runtime.js') })[view.name]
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
  const { modules } = linkViews(dir, files, 'h')
  assert.deepEqual(files['page.js'].elements.factories[0].required, [])
  assert.match(modules['page.js'], /export let open/)
})
test('expo without an entry exports a gallery and copies native fonts', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativeport-gallery-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.cpSync('examples/hello/web', path.join(root, 'web'), { recursive: true })
  fs.writeFileSync(path.join(root, 'web/a.ttf'), 'font')
  fs.appendFileSync(path.join(root, 'web/style.css'), '@font-face{font-family:"A";src:url(a.ttf)}@font-face{font-family:B;src:url(b.woff2)}')
  await run(['convert', path.join(root, 'web'), path.join(root, 'out'), 'el'])
  await run(['expo', path.join(root, 'out'), path.join(root, 'app')])
  assert.match(fs.readFileSync(path.join(root, 'app/src/fonts.js'), 'utf8'), /"A": require/)
  assert.ok(fs.existsSync(path.join(root, 'app/assets/fonts/a.ttf')))
  assert.match(fs.readFileSync(path.join(root, 'app/src/views.js'), 'utf8'), /HomeWelcome/)
  assert.match(fs.readFileSync(path.join(root, 'out/review.md'), 'utf8'), /@font-face B needs a local TTF/)
})
test('the tool contains no code from a particular app', () => {
  const read = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const file = path.join(dir, e.name)
      return e.isDirectory() ? read(file) : [fs.readFileSync(file, 'utf8')]
    })
  assert.doesNotMatch([...read('src'), ...read('examples')].join(''), /anemoly|satoshi|weightpage/i)
})
