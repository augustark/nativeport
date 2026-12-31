import fs from 'node:fs'
import path from 'node:path'
import { parse } from '@babel/parser'
import babel from '@babel/traverse'
import globals from 'globals'
import { NATIVE_GLOBALS, UNSUPPORTED_DOM } from './web-apis.js'

// Extract only the declarations reachable from a view, even in modules with browser-only siblings.
export function linkViews(root, files, helper) {
  const index = new Map(),
    outputs = new Map()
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
          if (!isVariable && !(q.isFunctionDeclaration() && b.constant)) continue
          const text = code.slice(n.start, n.end)
          if (id === helper && /document\.createElement\(/.test(text)) {
            table.set(id, { native: 'element' })
            continue
          }
          // Only a generic svg(tag, ...) helper maps to the renderer, not one that draws a fixed icon.
          const drawn = /document\.createElementNS\([^,]+,\s*(\w+)\)/.exec(text)?.[1]
          const [first] = (q.isVariableDeclarator() ? n.init : n)?.params ?? []
          if (drawn && first?.name === drawn) {
            table.set(id, { native: 'svg' })
            continue
          }
          const refs = new Set()
          let valid = true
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
              if (ref.scope === p.scope && ref !== b) refs.add(name)
            },
            MemberExpression(r) {
              if (!r.node.computed && UNSUPPORTED_DOM.test(r.node.property.name)) valid = false
            },
            JSXElement() {
              valid = false
            },
            ImportExpression() {
              valid = false
            },
            MetaProperty() {
              valid = false
            },
          })
          if (valid)
            table.set(id, {
              refs,
              code: (q.isVariableDeclarator() ? q.parent.kind + ' ' : '') + text,
              start: n.start,
            })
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
    return [...(entry.refs ?? [])].map((ref) => [file, ref])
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
  const modules = {}
  let svg = false
  for (const [file, entries] of outputs) {
    const imports = new Map(),
      body = []
    for (const { id, entry } of [...entries.values()].sort(
      (a, b) => (a.entry.start ?? 0) - (b.entry.start ?? 0),
    )) {
      if (entry.code) {
        body.push('export ' + entry.code + ';')
        continue
      }
      if (entry.native === 'svg') svg = true
      const target = entry.native
        ? 'drafts/' + (entry.native === 'svg' ? 'svg.js' : 'runtime.js')
        : (files[entry.target].candidate ? 'core/' : 'bindings/') + entry.target
      const rel = path.posix.relative(path.posix.dirname('bindings/' + file), target)
      const from = rel.startsWith('.') ? rel : './' + rel
      const original = entry.native ?? entry.imported
      if (!imports.has(from)) imports.set(from, [])
      imports.get(from).push(original === id ? id : original + ' as ' + id)
    }
    const lines = [...imports].map(
      ([from, names]) => 'import {' + names.join(',') + '} from ' + JSON.stringify(from),
    )
    const imported = [...entries.values()].filter((r) => !r.entry.code).map((r) => r.id)
    if (imported.length) lines.push('export {' + imported.join(',') + '}')
    modules[file] = [...lines, ...body].join('\n\n')
  }
  const screens = {}
  for (const [file, row] of Object.entries(files)) {
    const views = row.elements?.factories
    if (!views?.length) continue
    const lines = [
      'import * as drafts from ' +
        JSON.stringify(
          path.posix.relative(path.posix.dirname('screens/' + file), 'drafts/' + file + '.jsx'),
        ),
    ]
    if (views.some((f) => f.linked.length && f.kind === 'runtime'))
      lines.push("import {useMemo} from 'react'")
    if (views.some((f) => f.linked.length))
      lines.push(
        'import * as linked from ' +
          JSON.stringify(
            path.posix.relative(path.posix.dirname('screens/' + file), 'bindings/' + file),
          ),
      )
    for (const view of views) {
      if (view.linked.length && view.kind === 'runtime') {
        lines.push(
          'export function ' +
            view.name +
            '({dependencies,...props}){const resolved=useMemo(()=>({...linked,...dependencies}),[dependencies]);return <drafts.' +
            view.name +
            ' {...props} dependencies={resolved}/>}',
        )
        continue
      }
      lines.push(
        view.linked.length
          ? 'export function ' +
              view.name +
              '({dependencies,...props}){return <drafts.' +
              view.name +
              ' {...props} dependencies={{...linked,...dependencies}}/>}'
          : 'export const ' + view.name + '=drafts.' + view.name,
      )
    }
    screens[file + '.jsx'] = lines.join('\n')
  }
  return { modules, svg, screens }
}
