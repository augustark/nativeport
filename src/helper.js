import fs from 'node:fs'
import path from 'node:path'
import { parse } from '@babel/parser'
import babel from '@babel/traverse'

const HTML_TAGS =
  /^(a|article|aside|button|dialog|div|fieldset|footer|form|h[1-6]|header|img|input|label|li|main|nav|ol|option|p|section|select|small|span|strong|table|td|textarea|th|tr|ul)$/
const CLEAR_LEAD = 2

// Finds the function that builds elements, such as el('div', { className }, child).
export function findHelper(root, files) {
  const calls = new Map(),
    defined = new Set()
  const count = (name) => calls.set(name, (calls.get(name) ?? 0) + 1)
  for (const [file, row] of Object.entries(files)) {
    if (row.test || row.issues.some((i) => i.reason.startsWith('analysis failed'))) continue
    const code = fs.readFileSync(path.join(root, file), 'utf8')
    babel.default(parse(code, { sourceType: 'module', plugins: ['jsx'] }), {
      CallExpression({ node, scope, ...p }) {
        const [first, second] = node.arguments
        if (node.callee.type === 'Identifier' && HTML_TAGS.test(first?.value ?? '') && second?.type !== 'StringLiteral')
          count(node.callee.name)
        const isCreate = node.callee.property?.name === 'createElement' && first?.type === 'Identifier'
        const binding = isCreate && scope.getBinding(first.name)
        if (!binding || binding.kind !== 'param') return
        const fn = binding.scope.path
        const name = fn.node.id?.name ?? fn.parent.id?.name
        if (name && fn.node.params[0] === binding.identifier) defined.add(name)
      },
    })
  }
  const all = [...calls].map(([name, uses]) => ({ name, uses })).sort((a, b) => b.uses - a.uses)
  const known = all.filter(({ name }) => defined.has(name))
  const ranked = known.length ? known : all
  const isClear = ranked.length > 0 && ranked[0].uses >= CLEAR_LEAD * (ranked[1]?.uses ?? 0)
  return { name: isClear ? ranked[0].name : undefined, ranked }
}
