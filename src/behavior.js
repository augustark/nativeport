import { parse } from '@babel/parser'
import babel from '@babel/traverse'

const traverse = babel.default
const TIMERS = ['setTimeout', 'setInterval', 'requestAnimationFrame']
const PAGE_TARGET = /^(window|document|globalThis|self|document\.(body|documentElement|head)|(window\.)?matchMedia\([^]*\))$/
const DRAWS = /^(innerHTML|outerHTML|insertAdjacentHTML|append|appendChild|prepend|replaceChildren|replaceWith|textContent|createElement)$/
const FINDS = /^(getElementById|querySelector|querySelectorAll|closest|byId|\$|\$\$)$/
const READY = { DOMContentLoaded: true, load: true }

const nameOf = (node) => node?.name ?? node?.value
const isOwnWindow = (node) => node.type === 'MemberExpression' && !node.computed && /^(window|globalThis|self)$/.test(node.object.name)

// Joins the page's classic scripts into one module. They still share their names, as they did in the browser.
export function behaviorModule(scripts, handlers, note) {
  let code = ''
  const origins = []
  let line = 1
  for (const { file, code: source, line: firstLine } of scripts) {
    const text = source.replace(/^\uFEFF/, '').replace(/^\s*\n/, '').trimEnd()
    if (!text) continue
    const skipped = source.slice(0, source.indexOf(text.slice(0, 1))).split('\n').length - 1
    const header = `// ${file}\n`
    const needsEnd = code && !/;\s*$/.test(code)
    const piece = (needsEnd ? '\n;' : code ? '\n' : '') + '\n' + header + text
    origins.push({ from: line + piece.slice(0, piece.length - text.length).split('\n').length - 1, file, line: firstLine + skipped })
    code += piece
    line += piece.split('\n').length - 1
  }
  const place = (at) => {
    const origin = origins.filter((o) => o.from <= at).at(-1) ?? origins[0]
    return { file: origin.file, line: at - origin.from + origin.line }
  }
  let tree
  try {
    tree = parse(code, { sourceType: 'script' })
  } catch (error) {
    const { file, line: at } = place(error.loc?.line ?? 1)
    throw Error(`${file}:${at} ${error.message.replace(/ \(\d+:\d+\)$/, '')}`)
  }
  const edits = []
  const edit = (start, end, text) => edits.push({ start, end, text })
  const source = (node) => code.slice(node.start, node.end)
  const timers = new Set()
  const listeners = []
  const drawing = new Map()
  const inlineNames = new Set()
  const report = (node, text) => note(text, place(node.loc.start.line))
  let program
  let readsState = false

  const isGlobal = (path, name) => !path.scope.hasBinding(name, true)
  const ownerOf = (path) => {
    const owner = path.findParent((p) => p.isFunction() && (p.node.id || p.parentPath.isVariableDeclarator() || p.parentPath.isObjectProperty()))
    return owner && { name: nameOf(owner.node.id ?? owner.parent.id ?? owner.parent.key), node: owner.node }
  }
  function draws(path, kind) {
    const owner = ownerOf(path)
    const key = owner?.node ?? program.node
    if (!drawing.has(key)) drawing.set(key, { name: owner?.name ?? 'top level', ...place((owner?.node ?? path.node).loc.start.line), how: new Set(), touches: new Set() })
    drawing.get(key).how.add(kind)
  }
  function runWhenReady(start, handler, end, type) {
    edit(start, handler.start, 'queueMicrotask(() => (')
    edit(handler.end, end, `)(new Event('${type}')))`)
  }

  traverse(tree, {
    Program: { enter(path) { program = path } },
    CallExpression(path) {
      const { callee, arguments: args } = path.node
      const member = callee.type === 'MemberExpression' ? callee.property.name : undefined
      const name = callee.type === 'Identifier' ? callee.name : isOwnWindow(callee) ? member : undefined
      if (TIMERS.includes(name) && (callee.type === 'MemberExpression' || isGlobal(path, name))) {
        timers.add(name)
        if (callee.type === 'MemberExpression') edit(callee.start, callee.property.start, '')
      }
      if (member && DRAWS.test(member)) draws(path, member)
      if (callee.object?.name === 'document' && /^(write|writeln|open)$/.test(member)) report(path.node, `document.${member} can not run after the page has loaded`)
      if (member !== 'addEventListener' && !(name === 'addEventListener' && isGlobal(path, name))) return
      const target = callee.type === 'MemberExpression' ? source(callee.object) : 'window'
      const [type, handler, options] = args
      const owner = ownerOf(path)
      listeners.push({ type: type?.value ?? 'chosen at runtime', target: target.replace(/\s+/g, ' ').slice(0, 80), in: owner?.name, ...place(path.node.loc.start.line) })
      if (!handler || !PAGE_TARGET.test(target)) return
      if (READY[type?.value] && /^(window|document|globalThis|self)$/.test(target)) {
        runWhenReady(path.node.start, handler, path.node.end, type.value)
        return
      }
      if (!options) edit(handler.end, handler.end, ', { signal: pageSignal }')
      else if (options.type === 'ObjectExpression') edit(options.start + 1, options.start + 1, ' signal: pageSignal,')
      else if (options.type === 'BooleanLiteral') edit(options.start, options.end, `{ capture: ${options.value}, signal: pageSignal }`)
      else edit(options.start, options.end, `{ capture: ${source(options)} === true, ...${source(options)}, signal: pageSignal }`)
    },
    AssignmentExpression(path) {
      const { left, right } = path.node
      const key = left.type === 'MemberExpression' && left.property.name
      if (key && DRAWS.test(key)) draws(path, key)
      if (key === 'onload' && isOwnWindow(left) && path.parentPath.isExpressionStatement()) runWhenReady(path.node.start, right, path.node.end, 'load')
      else if (key && /^on[a-z]+$/.test(key)) {
        listeners.push({ type: key.slice(2), target: source(left.object), in: ownerOf(path)?.name, ...place(path.node.loc.start.line) })
        if (PAGE_TARGET.test(source(left.object))) report(path.node, `${source(left)} stays set after the page unmounts`)
      }
    },
    'MemberExpression|OptionalMemberExpression'(path) {
      const { object, property } = path.node
      if (object.name === 'document' && property.name === 'currentScript') report(path.node, 'document.currentScript is empty in a module')
      if (object.name === 'document' && property.name === 'readyState' && !path.node.computed) {
        readsState = true
        edit(path.node.start, path.node.end, 'pageState')
      }
      if (isOwnWindow(path.node) && program.scope.hasOwnBinding(property.name) && !path.parentPath.isAssignmentExpression({ left: path.node })) inlineNames.add(property.name)
    },
    ThisExpression(path) {
      if (!path.findParent((p) => (p.isFunction() && !p.isArrowFunctionExpression()) || p.isClass())) edit(path.node.start, path.node.end, 'window')
    },
    WithStatement(path) { report(path.node, 'with does not work in a module') },
    'StringLiteral|TemplateElement'(path) {
      const text = path.node.value.raw ?? path.node.value
      for (const [, body] of text.matchAll(/\son[a-z]+=\\?["']([^"']*)/g))
        for (const [name] of body.matchAll(/[A-Za-z_$][\w$]*/g)) if (program.scope.hasOwnBinding(name)) inlineNames.add(name)
    },
  })
  // What each drawing function looks up tells a developer which elements it changes.
  for (const [owner, entry] of drawing) {
    traverse(tree, {
      CallExpression(path) {
        const { callee, arguments: args } = path.node
        if (!FINDS.test(callee.property?.name ?? callee.name) || args[0]?.type !== 'StringLiteral') return
        const mine = owner === program.node ? !ownerOf(path) : ownerOf(path)?.node === owner
        if (mine) entry.touches.add((/^(getElementById|byId)$/.test(callee.property?.name ?? callee.name) ? '#' : '') + args[0].value)
      },
    })
  }

  const implicit = Object.entries(program.scope.globals)
    .filter(([name, node]) => node && !['window', 'document'].includes(name) && isImplicit(tree, name))
    .map(([name]) => name)
  for (const { start, end, text } of edits.sort((a, b) => b.start - a.start || b.end - a.end)) code = code.slice(0, start) + text + code.slice(end)
  const functions = [...inlineNames].filter((name) => program.scope.getOwnBinding(name).kind === 'hoisted')
  const others = [...inlineNames].filter((name) => !functions.includes(name))
  for (const name of others) if (!program.scope.getOwnBinding(name).constant) note(`window.${name} keeps its first value`)
  const expose = (list) => list.length && `Object.assign(window, { ${list.join(', ')} });`
  const usesSignal = timers.size || code.includes('pageSignal')
  const before = [
    readsState && "// React starts this script after loading, but the script expects to run during it.\nlet pageState = 'loading';",
    timers.size && `const { ${[...timers].join(', ')} } = timersUntil(pageSignal);`,
    implicit.length && `let ${implicit.join(', ')};`,
    expose(functions),
  ]
  const after = [
    expose(others),
    ...handlers.map(({ marker, name, code: body }) =>
      name === 'onload' ? `queueMicrotask(() => { ${body} });` : `document.querySelector('[data-on="${marker}"]').${name} = function (event) { ${body} };`),
  ]
  if (readsState) after.push("queueMicrotask(() => { pageState = 'complete'; });")
  const text = [
    timers.size && "import { timersUntil } from '@/behavior';\n",
    `export function start(${usesSignal ? 'pageSignal' : ''}) {`,
    ...before, code.trim(), ...after, '}', '',
  ].filter((part) => part !== undefined && part !== false && part !== 0).join('\n')
  try {
    parse(text, { sourceType: 'module' })
  } catch (error) {
    throw Error('The scripts do not work as a module: ' + error.message)
  }
  return { code: text, listeners, drawing: [...drawing.values()].map((d) => ({ ...d, how: [...d.how], touches: [...d.touches] })) }
}

// Assigning to an undeclared name creates a global in a classic script and fails in a module.
function isImplicit(tree, name) {
  let found = false
  traverse(tree, {
    AssignmentExpression(path) {
      if (path.node.left.name === name && !path.scope.hasBinding(name, true) && !/^(location|name|status|on[a-z]+)$/.test(name)) found = true
    },
  })
  return found
}
