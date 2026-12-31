import fs from 'node:fs'
import path from 'node:path'
import { build } from 'esbuild'
import { parse } from '@babel/parser'
import { fileURLToPath } from 'node:url'

const dir = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(dir,'../../..')
const source = path.resolve(process.argv[2] ?? path.join(root, '../anemoly'))
const output = path.resolve(process.argv[3] ?? path.join(root, 'phase-6'))
const read = (p) => fs.readFileSync(p, 'utf8')
const file = 'app/weightpage.js'
const original = read(path.join(source, file))
const draft = read(path.join(output, 'drafts', file + '.jsx'))
const report = JSON.parse(read(path.join(output, 'report.json')))
const meta = report.files[file].elements
function functions(code) {
  const nodes = parse(code, { sourceType: 'module', plugins: ['jsx'] }).program.body
  return Object.fromEntries(
    nodes.flatMap((node) => {
      const fn = node.declaration ?? node
      return fn.type === 'FunctionDeclaration'
        ? [[fn.id.name, code.slice(node.start, node.end)]]
        : []
    }),
  )
}
const before = functions(original),
  after = functions(draft)
const screens = ['overview', 'historyView', 'patternsView'].map((id, i) => {
  const f = meta.factories.find((f) => f.source === id)
  if (!f || !before[id] || !after[f.name])
    throw Error('Reconvert Weight before building the viewer')
  return {
    ...f,
    title: ['Overview', 'History', 'Patterns'][i],
    original: before[id],
    draft: [after['build' + f.name], after[f.name]].filter(Boolean).join('\n'),
  }
})
const css = read(path.join(source, 'app/style.css')).replace(
  /url\("([^"]+\.(ttf|woff2))"\)/g,
  (_, font) =>
    'url(data:font/' +
    path.extname(font).slice(1) +
    ';base64,' +
    fs.readFileSync(path.join(source, 'app', font)).toString('base64') +
    ')',
)
const bundle = await build({
  resolveExtensions: ['.web.js', '.js', '.jsx', '.json'],
  entryPoints: [path.join(dir, 'frame.jsx')],
  bundle: true,
  write: false,
  minify: true,
  jsx: 'automatic',
  platform: 'browser',
  alias: {
    'react-native-svg': path.join(root, 'node_modules/react-native-svg/lib/module/elements.web.js'),
    'react-native': 'react-native-web',
    'native-output': output,
    'web-source': path.join(source, 'app'),
  },
  define: { 'process.env.NODE_ENV': '"production"', __DEV__: 'false' },
  plugins: [
    {
      name: 'weight-sample',
      setup(b) {
        // SVG's touch mixin imports an Android-only press sound even for web targets.
        b.onLoad({ filter: /NativeSvgSoundModule\.js$/ }, () => ({
          contents: 'export default null',
        }))
        b.onLoad({ filter: /weightpage\.js$/ }, ({ path: p }) => {
          if (path.resolve(p) !== path.join(source, file)) return
          // The preview must never query the original user's findings or write a reading.
          return {
            contents:
              original.replace('findingLink, findingsSection,', '') +
              '\nconst findingLink=()=>el("section",{hidden:true}), findingsSection=()=>note("Findings unavailable in preview.")\nexport {overview,historyView,patternsView}',
            resolveDir: path.dirname(p),
          }
        })
      },
    },
  ],
})
const data = { screens, css, script: bundle.outputFiles[0].text, skipped: meta.skipped }
const html = read(path.join(dir, 'index.html'))
  .replace('/*STYLE*/', () => read(path.join(dir, 'viewer.css')))
  .replace('/*DATA*/', () => JSON.stringify(data).replaceAll('<', '\\u003c'))
  .replace('/*SCRIPT*/', () => read(path.join(dir, 'viewer.js')))
fs.writeFileSync(path.join(output, 'viewer.html'), html)
console.log('Viewer ready', path.join(output, 'viewer.html'))
