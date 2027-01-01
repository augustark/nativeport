import fs from 'node:fs'
import path from 'node:path'
import {parse} from '@babel/parser'
import babel from '@babel/traverse'
import globals from 'globals'
import postcss from 'postcss'
import { NATIVE_GLOBALS } from './web-apis.js'

// Converted tests run in Node, so these are not browser features there.
const NODE_ONLY = new Set(['process', 'Buffer', 'Blob', 'TextEncoder', 'TextDecoder', 'crypto', 'atob', 'btoa'])
const skip = new Set(['node_modules','dist','build','coverage','vendor','android','ios'])
function* walk(root, dir='') {
  for (const entry of fs.readdirSync(path.join(root,dir),{withFileTypes:true})) {
    if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue
    const file = path.posix.join(dir,entry.name)
    if (entry.isDirectory() && !skip.has(entry.name)) yield* walk(root,file)
    if (entry.isFile()) yield file
  }
}

export function analyze(root) {
  const files = {}, styles = {}, ignored = []
  for (const file of walk(root)) {
    const css = file.endsWith('.css')
    if (!css && !/\.(m?js|jsx)$/.test(file)) { ignored.push(file); continue }
    const code = fs.readFileSync(path.join(root,file),'utf8')
    const row = {issues:[],imports:[],test:/(^|\/)(__tests__|tests?)\/|\.(test|spec)\./.test(file)}
    const issue = (node,reason) => { row.issues.push({line:node.loc?.start.line,reason}) }
    function dependency(node) {
      const id = node.source.value
      if (row.test && ['node:test','node:assert','node:assert/strict'].includes(id)) return
      if (!/^\.\.?\//.test(id) || id.includes('\\')) return issue(node,'external '+id)
      row.imports.push(path.posix.join(path.posix.dirname(file),id))
    }
    try {
      if (css) {
        const sheet = postcss.parse(code,{from:file})
        const rules = []
        sheet.walkRules(r => rules.push({selector:r.selector,line:r.source.start.line}))
        styles[file] = {rules}
        continue
      }
      files[file] = row
      const tree = parse(code,{sourceType:'module',plugins:['jsx'],createImportExpressions:true})
      babel.default(tree,{
        ImportDeclaration:p=>dependency(p.node),
        ExportAllDeclaration:p=>dependency(p.node),
        ExportNamedDeclaration(p){ if(p.node.source) dependency(p.node) },
        ImportExpression:p=>issue(p.node,'dynamic import'),
        MetaProperty:p=>issue(p.node,'meta property'),
        JSXElement:p=>issue(p.node,'JSX'),
        JSXFragment:p=>issue(p.node,'JSX'),
        ReferencedIdentifier(p) {
          const name = p.node.name
          if (!p.scope.getBinding(name) && !NATIVE_GLOBALS.has(name) && !(row.test && NODE_ONLY.has(name)) && (!Object.hasOwn(globals.builtin,name) ||
            ['globalThis','eval','Function'].includes(name))) issue(p.node,'global '+name)
        },
        MemberExpression(p) {
          const key = p.node.computed ? p.node.property.value : p.node.property.name
          if (/^(classList|innerHTML|textContent|querySelector(All)?|appendChild|replaceChildren|addEventListener|createElement|createObjectURL|revokeObjectURL)$/.test(key))
            issue(p.node,'DOM .'+key)
        }
      })
    } catch(error) {
      if (css) styles[file]={error:error.message}
      else issue({},'analysis failed: '+error.message)
    }
  }
  for (const row of Object.values(files)) {
    row.imports = [...new Set(row.imports)]
    row.blockedBy = row.imports.filter(id=>!Object.hasOwn(files,id) || (!row.test && files[id].test))
    row.candidate = !row.issues.length && !row.blockedBy.length
  }
  let changed
  do {
    changed = false
    for (const row of Object.values(files)) {
      if (row.candidate && row.imports.some(id=>!files[id]?.candidate)) {
        changed = true
        row.candidate = false
      }
    }
  } while(changed)
  for (const row of Object.values(files))
    row.blockedBy = row.imports.filter(id=>!files[id]?.candidate || (!row.test && files[id].test))
  const rows = Object.values(files)
  const counts = rows => ({total:rows.length,candidates:rows.filter(r=>r.candidate).length})
  return {modules:counts(rows.filter(r=>!r.test)),tests:counts(rows.filter(r=>r.test)),files,styles,ignored}
}

