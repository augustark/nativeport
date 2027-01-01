import fs from 'node:fs'
import path from 'node:path'
import { parse } from '@babel/parser'
import babel from '@babel/traverse'
import globals from 'globals'
import { importPath } from './layout.js'
import { NATIVE_GLOBALS, UNSUPPORTED_DOM } from './web-apis.js'

const NATIVE_FILES = { element: 'src/dom/index.ts', svg: 'src/dom/svg.ts' }

// Extracts the declarations that views and plain logic modules can use, even next to browser-only ones.
export function linkViews(root, files, helper, places) {
  const index = new Map(),
    outputs = new Map(),
    exported = new Map(),
    setups = new Map()
  function bindings(file) {
    if (index.has(file)) return index.get(file)
    const table = new Map()
    index.set(file, table)
    if (
      !files[file] ||
      files[file].test ||
      files[file].issues.some((i) => i.reason.startsWith('analysis failed'))
    )
      return table
    const code = fs.readFileSync(path.join(root, file), 'utf8')
    const tree = parse(code, {
      sourceType: 'module',
      plugins: ['jsx'],
      createImportExpressions: true,
    })
    babel.default(tree, {
      Program(p) {
        // Reads which module names some code uses, and whether it runs without a browser.
        function inspect(q, self) {
          const refs = new Set()
          let valid = true
          const invalidate = () => {
            valid = false
          }
          q.traverse({
            ReferencedIdentifier(r) {
              const name = r.node.name
              const ref = r.scope.getBinding(name)
              if (!ref) {
                if (
                  !NATIVE_GLOBALS.has(name) &&
                  (!Object.hasOwn(globals.builtin, name) ||
                  ['globalThis', 'eval', 'Function'].includes(name))
                )
                  valid = false
                return
              }
              if (ref.scope === p.scope && ref !== self) refs.add(name)
            },
            MemberExpression(r) {
              if (!r.node.computed && UNSUPPORTED_DOM.test(r.node.property.name)) valid = false
            },
            JSXElement: invalidate,
            ImportExpression: invalidate,
            MetaProperty: invalidate,
          })
          return { refs, valid }
        }
        exported.set(file, exportedNames(p.node))
        for (const [id, b] of Object.entries(p.scope.bindings)) {
          const q = b.path,
            n = q.node
          if (q.isImportSpecifier()) {
            const target = path.posix.join(path.posix.dirname(file), q.parent.source.value)
            if (files[target] && !files[target].test)
              table.set(id, { target, imported: n.imported.name })
            continue
          }
          const isVariable = q.isVariableDeclarator() && n.id.type === 'Identifier'
          const isDeclaration = q.isFunctionDeclaration() || q.isClassDeclaration()
          if (!isVariable && !(isDeclaration && b.constant)) continue
          const text = code.slice(n.start, n.end)
          if (id === helper && /document\.createElement\(/.test(text)) {
            table.set(id, { native: 'element' })
            continue
          }
          // Only a generic svg(tag, ...) helper maps to the renderer, not one that draws a fixed icon.
          const drawn = /document\.createElementNS\([^,]+,\s*(\w+)\)/.exec(text)?.[1]
          const [first] = (isVariable ? n.init : n)?.params ?? []
          if (drawn && first?.name === drawn) {
            table.set(id, { native: 'svg' })
            continue
          }
          const { refs, valid } = inspect(q, b)
          if (valid)
            table.set(id, {
              refs,
              code: (q.isVariableDeclarator() ? q.parent.kind + ' ' : '') + text,
              start: n.start,
            })
        }
        // Statements such as "for (...) names.set(...)" fill a constant after it is declared.
        for (const q of p.get('body')) {
          if (!q.isExpressionStatement() && !q.isLoop() && !q.isIfStatement() && !q.isBlockStatement()) continue
          const { refs, valid } = inspect(q)
          const filled = [...refs].filter((name) => p.scope.bindings[name].path.isVariableDeclarator())
          if (!valid || !filled.length) continue
          const id = 'setup at ' + q.node.start
          table.set(id, { refs, code: code.slice(q.node.start, q.node.end), start: q.node.start, isSetup: true })
          for (const name of filled) setups.set(keyFor(file, name), [...(setups.get(keyFor(file, name)) ?? []), id])
        }
        p.stop()
      },
    })
    return table
  }
  const keyFor = (file, id) => file + '#' + id
  function dependenciesOf(file, id) {
    const entry = bindings(file).get(id)
    if (!entry) return null
    if (entry.target) return files[entry.target].candidate ? [] : [[entry.target, entry.imported]]
    return [...(entry.refs ?? []), ...setupsOf(file, id)].map((ref) => [file, ref])
  }
  const isUsable = new Map()
  function setupsOf(file, id) {
    return (setups.get(keyFor(file, id)) ?? []).filter((setup) => {
      const key = keyFor(file, setup)
      if (!isUsable.has(key)) {
        isUsable.set(key, true)
        isUsable.set(key, Boolean(get(file, setup)))
      }
      return isUsable.get(key)
    })
  }
  // Links a name only when everything it reaches can be extracted. Cycles are fine.
  function get(file, id) {
    const reached = new Set(),
      waiting = [[file, id]]
    while (waiting.length) {
      const [f, name] = waiting.pop()
      if (reached.has(keyFor(f, name))) continue
      reached.add(keyFor(f, name))
      const next = dependenciesOf(f, name)
      if (!next) return null
      waiting.push(...next)
    }
    return { file, id }
  }
  function use(record) {
    const { file, id } = record
    const entry = bindings(file).get(id)
    if (!outputs.has(file)) outputs.set(file, new Map())
    if (outputs.get(file).has(id)) return
    outputs.get(file).set(id, { id, entry })
    for (const [f, name] of dependenciesOf(file, id)) use({ file: f, id: name })
  }
  for (const [file, row] of Object.entries(files)) {
    for (const view of row.elements?.factories ?? []) {
      view.linked = []
      view.required = []
      for (const name of view.dependencies) {
        const record = get(file, name)
        if (record) {
          use(record)
          view.linked.push(name)
        } else view.required.push(name)
      }
    }
  }
  // A logic module is often blocked by one import only. Everything else in it still works.
  const missing = {}
  for (const [file, row] of Object.entries(files)) {
    const place = places.get(file)
    if (row.test || row.candidate || !place || place.folder) continue
    bindings(file)
    const names = exported.get(file) ?? []
    for (const name of names) {
      const record = get(file, name)
      if (record) use(record)
    }
    missing[file] = names.filter((name) => !outputs.get(file)?.has(name))
  }
  const modules = {}
  let svg = false
  for (const [file, entries] of outputs) {
    const imports = new Map(),
      body = []
    for (const { id, entry } of [...entries.values()].sort(
      (a, b) => (a.entry.start ?? 0) - (b.entry.start ?? 0),
    )) {
      if (entry.code) {
        body.push((entry.isSetup ? '' : 'export ') + entry.code + ';')
        continue
      }
      if (entry.native === 'svg') svg = true
      const target = entry.native ? NATIVE_FILES[entry.native] : places.get(entry.target).helpers
      const from = importPath(places.get(file).helpers, target)
      const original = entry.native ?? entry.imported
      if (!imports.has(from)) imports.set(from, [])
      imports.get(from).push(original === id ? id : original + ' as ' + id)
    }
    const lines = [...imports].map(
      ([from, names]) => 'import {' + names.join(',') + '} from ' + JSON.stringify(from),
    )
    const imported = [...entries.values()].filter((r) => !r.entry.code).map((r) => r.id)
    if (imported.length) lines.push('export {' + imported.join(',') + '}')
    modules[file] = [lines.join('\n'), ...body].join('\n\n')
  }
  const names = new Map([...outputs].map(([file, entries]) => [file, new Set(entries.keys())]))
  return { modules, svg, names, missing }
}
function exportedNames(program) {
  return program.body.flatMap((node) => {
    if (node.type === 'ExportDefaultDeclaration' || node.type === 'ExportAllDeclaration') return ['default']
    if (node.type !== 'ExportNamedDeclaration') return []
    const { declaration, specifiers } = node
    if (!declaration) return specifiers.map((s) => s.exported.name ?? s.exported.value)
    return (declaration.declarations ?? [declaration]).flatMap(({ id }) => id.name ?? [])
  })
}
