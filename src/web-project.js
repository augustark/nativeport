import fs from 'node:fs'
import path from 'node:path'
import { parse } from '@babel/parser'
import { format } from 'prettier'
import { behaviorModule } from './behavior.js'
import { attribute, isElement, isRemote, readPage, textOf } from './html.js'
import { componentCode, kebab, pageComponents, pascal, spacingRules } from './jsx.js'
import { webNotes } from './web-notes.js'

const { posix } = path
const IGNORED = /^(node_modules|\..*|dist|build|coverage|compare-report)$/
const ASSET = /\.(png|jpe?g|gif|webp|avif|svg|ico|mp4|webm|mp3|wav|ogg|woff2?|ttf|otf|json|webmanifest|pdf|txt)$/i
const PACKAGE_FILE = /(^|\/)(package(-lock)?|[jt]sconfig)\.json$/
const template = (name) => fs.readFileSync(new URL('./templates/web/' + name, import.meta.url), 'utf8')
const json = (value) => JSON.stringify(value, null, 2) + '\n'
const tidy = (code, parser = 'babel-ts') => format(code, { parser, singleQuote: true, printWidth: 100 })
const isLocal = (url) => url && !isRemote(url) && !/^([a-z][a-z0-9+.-]*:|#)/i.test(url)

function listFiles(root, folder = '') {
  return fs.readdirSync(path.join(root, folder), { withFileTypes: true }).flatMap((entry) => {
    if (IGNORED.test(entry.name)) return []
    const file = posix.join(folder, entry.name)
    return entry.isDirectory() ? listFiles(root, file) : [file]
  })
}
export const listPages = (root) => listFiles(root).filter((file) => /\.html?$/i.test(file))
export const routeOf = (page) => '/' + page.replace(/\.html?$/i, '').replace(/(^|\/)index$/, '')
const pageUrl = (page, isNext) => (isNext ? routeOf(page) : page === 'index.html' ? '/' : '/' + page)

// Resolves an address in a source file to a path inside the project, or undefined when it points outside.
function resolveUrl(from, url) {
  const [file] = url.split(/[?#]/)
  let decoded = file
  try { decoded = decodeURIComponent(file) } catch { /* A stray % is part of the name. */ }
  const target = posix.normalize(decoded.startsWith('/') ? decoded.slice(1) : posix.join(posix.dirname(from), decoded))
  return target.startsWith('..') ? undefined : target
}

function collectStyles(root, page, styles, add, note) {
  const sheets = []
  const imports = []
  function copyUrls(file, css) {
    for (const [, url] of css.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
      if (!isLocal(url)) continue
      const asset = resolveUrl(file, url)
      if (asset && fs.existsSync(path.join(root, asset))) add('src/styles/' + asset, fs.readFileSync(path.join(root, asset)))
      else note(`Missing file ${url}`, { file })
    }
    for (const [, url] of css.matchAll(/@import\s+(?:url\()?\s*["']?([^"')\s;]+)/g)) if (isLocal(url)) copySheet(resolveUrl(file, url))
  }
  function copySheet(file, media) {
    const from = file && path.join(root, file)
    if (!from || !fs.existsSync(from)) return note(`Missing stylesheet ${file}`, { file: page })
    const css = fs.readFileSync(from, 'utf8')
    const isWrapped = media && media !== 'all'
    const target = isWrapped ? file.replace(/\.css$/, `.${kebab(media)}.css`) : file
    sheets.push(css)
    add('src/styles/' + target, isWrapped ? `@media ${media} {\n${css}\n}\n` : css)
    copyUrls(file, css)
    return target
  }
  let inlineCount = 0
  for (const { href, code, media, line } of styles) {
    if (href !== undefined) {
      const target = copySheet(resolveUrl(page, href), media)
      if (target) imports.push(target)
      continue
    }
    const suffix = ++inlineCount === 1 ? '' : '-' + inlineCount
    const target = page.replace(/\.html?$/i, `.page${suffix}.css`)
    sheets.push(code)
    const css = code.replace(/^\s*\n/, '').trimEnd() + '\n'
    add('src/styles/' + target, media && media !== 'all' ? `@media ${media} {\n${css}}\n` : css)
    copyUrls(page, code)
    imports.push(target)
  }
  return { sheets, imports }
}

function collectScripts(root, page, scripts, add, note) {
  const classic = []
  const modules = []
  function copyModule(file, code) {
    add('src/scripts/' + file, code)
    for (const node of parse(code, { sourceType: 'module' }).program.body) {
      const from = node.source?.value
      if (!from) continue
      if (!/^[./]/.test(from)) { note(`Module import ${from} needs a package or a local copy`, { file, line: node.loc.start.line }); continue }
      const target = resolveUrl(file, from)
      if (target && fs.existsSync(path.join(root, target))) copyModule(target, fs.readFileSync(path.join(root, target), 'utf8'))
      else note(`Missing module ${from}`, { file, line: node.loc.start.line })
    }
  }
  for (const { src, code, type, line, codeLine } of scripts) {
    const where = { file: page, line }
    if (type === 'importmap') note('Import maps are not converted', where)
    else if (src !== undefined && !isLocal(src)) note(`Remote script ${src} is not loaded. Install its package or add a local copy`, where)
    else {
      const file = src === undefined ? page : resolveUrl(page, src)
      if (!file || !fs.existsSync(path.join(root, file))) { note(`Missing script ${src}`, where); continue }
      const text = src === undefined ? code : fs.readFileSync(path.join(root, file), 'utf8')
      if (type !== 'module') classic.push({ file, code: text, line: src === undefined ? codeLine : 1 })
      else {
        const target = src === undefined ? page.replace(/\.html?$/i, `.module${modules.length || ''}.js`) : file
        copyModule(target, text)
        modules.push(target)
      }
    }
  }
  return { classic, modules }
}

// Builds a React (Vite) or Next app in memory, in the same form as buildProject.
export async function buildWebProject(root, { name, target, pages, rendered }) {
  const isNext = target === 'next'
  const project = new Map()
  const add = (file, data, isStarter = false) => project.set(file, { data, isStarter })
  const unreadable = {}
  const built = []
  const known = new Set(pages)
  let searchable = ''

  for (const page of pages) {
    const notes = []
    const note = (text, where = {}) => {
      const entry = { text, file: where.file ?? page, line: where.line }
      if (!notes.some((n) => n.text === entry.text && n.file === entry.file && n.line === entry.line)) notes.push(entry)
    }
    try {
      const source = fs.readFileSync(path.join(root, page), 'utf8')
      const original = readPage(source)
      const { html, head, body } = rendered ? readPage(rendered.get(page)) : original
      if (original.isQuirky) note('The page has no doctype, so browsers drew it in quirks mode. The app uses standards mode')
      const { sheets, imports } = collectStyles(root, page, original.styles, add, note)
      const { classic, modules } = collectScripts(root, page, original.scripts, add, note)
      const markers = new WeakMap()
      const handlers = []
      const seen = new WeakMap()
      const handler = (node, event, code) => {
        if (!markers.has(node)) { markers.set(node, String(handlers.length + 1)); seen.set(node, new Set()) }
        const marker = markers.get(node)
        if (!seen.get(node).has(event)) { seen.get(node).add(event); handlers.push({ marker, name: event, code }) }
        return marker
      }
      const bodyEvents = body.attrs.filter((a) => /^on[a-z]+$/.test(a.name))
      for (const { name: event, value } of bodyEvents)
        if (event === 'onload') handlers.push({ name: 'onload', code: value })
        else note(`body ${event} is not converted`)
      const link = (url) => {
        if (!isLocal(url)) return url
        const file = resolveUrl(page, url)
        if (!file) return url
        const rest = /[?#].*$/.exec(url)?.[0] ?? ''
        if (known.has(file)) return pageUrl(file, isNext) + rest
        if (/\.html?$/i.test(file)) note(`Links to ${file}, which is not part of this conversion`)
        return '/' + encodeURI(file) + rest
      }
      const pageName = pascal(page.replace(/\.html?$/i, '')) || 'Home'
      const parts = pageComponents(body, pageName, { spacing: spacingRules(sheets), link, handler, note })
      const behavior = classic.length || handlers.length ? behaviorModule(classic, handlers, note) : undefined
      built.push({ page, html, head, body, imports, modules, behavior, parts, pageName, notes, link, note })
      searchable += source + classic.map((s) => s.code).join('\n') + sheets.join('\n')
    } catch (error) {
      unreadable[page] = error.message
    }
  }
  if (!built.length) throw Error('No page could be converted\n' + Object.entries(unreadable).map(([f, e]) => `  ${f}: ${e}`).join('\n'))

  const shared = await shareComponents(built, add)
  const hasBehavior = !rendered && built.some((p) => p.behavior)
  if (hasBehavior) add('src/behavior.ts', template('behavior.ts'))
  for (const item of built) await (isNext ? addNextPage : addReactPage)(item, { add, shared, isSnapshot: Boolean(rendered) })

  for (const file of listFiles(root))
    if (ASSET.test(file) && !PACKAGE_FILE.test(file) && !project.has('src/styles/' + file) && searchable.includes(posix.basename(file)))
      add('public/' + file, fs.readFileSync(path.join(root, file)))
  for (const [file, data] of Object.entries(isNext ? nextFiles(name, built) : reactFiles(name, built))) add(file, file.endsWith('.ts') ? await tidy(data) : data, true)

  const views = built.map(({ page, parts }) => ({ page, url: pageUrl(page, isNext), name: parts.page.name }))
  const summary = { pages: built.length, components: built.reduce((sum, p) => sum + p.parts.components.length, 0), notes: built.reduce((sum, p) => sum + p.notes.length, 0) }
  add('docs/conversion.md', webNotes(built, { isSnapshot: Boolean(rendered), pageFile: (p) => pageFolder(p, isNext) }))
  return { project, views, summary, unreadable }
}

// Parts with the same code on several pages move to src/components, together with the parts they use.
async function shareComponents(built, add) {
  const counts = new Map()
  for (const { parts } of built) {
    const keys = new Map()
    for (const part of parts.components) {
      part.key = componentCode(part) + part.uses.map((use) => keys.get(use)).join('')
      keys.set(part.name, part.key)
      counts.set(part.key, (counts.get(part.key) ?? 0) + 1)
    }
  }
  const files = new Map()
  const byName = new Map()
  for (const { parts } of built) {
    const local = new Set()
    for (const part of parts.components) {
      const isFree = (byName.get(part.name) ?? part.key) === part.key
      if (counts.get(part.key) < 2 || !isFree || part.uses.some((use) => local.has(use))) { local.add(part.name); continue }
      byName.set(part.name, part.key)
      files.set(part.key, '@/components/' + kebab(part.name))
    }
    for (const part of parts.components) {
      const target = files.get(part.key)
      if (!target) continue
      const imports = part.uses.map((use) => `import { ${use} } from '${files.get(parts.components.find((p) => p.name === use).key)}';`)
      const code = componentCode(part, { keyword: 'export function' })
      add('src/' + target.slice(2) + '.tsx', await tidy([...styleType(code), ...imports, code].join('\n')))
    }
  }
  return files
}
const styleType = (code) => (code.includes('as CSSProperties') ? ["import type { CSSProperties } from 'react';"] : [])

function pageFolder(page, isNext) {
  const slug = kebab(page.replace(/\.html?$/i, '')) || 'index'
  return isNext ? `src/app/(${slug})${routeOf(page).replace(/\/_/g, '/%5F').replace(/\/$/, '')}` : `src/pages/${slug}`
}

function pageCode({ parts, behavior, modules }, shared, { isSnapshot, isClient }) {
  const own = parts.components.filter((part) => !shared.has(part.key))
  const uses = [...new Set([parts.page, ...own].flatMap((part) => part.uses))]
  const imported = parts.components.filter((part) => shared.has(part.key) && uses.includes(part.name))
  const runs = !isSnapshot && behavior
  const loads = isSnapshot ? [] : modules
  const setup = [
    runs && 'useBehavior(start);',
    loads.length && `useEffect(() => { ${loads.map((file) => `void import('@/scripts/${file}');`).join('')} }, []);`,
  ].filter(Boolean)
  const body = [...own.map((part) => componentCode(part)), componentCode(parts.page, { keyword: 'export default function', setup: setup.length ? '\n' + setup.join('\n') + '\n' : '' })].join('\n\n')
  return tidy([
    isClient && setup.length ? "'use client';\n" : '',
    ...styleType(body),
    loads.length ? "import { useEffect } from 'react';" : '',
    runs ? "import { useBehavior } from '@/behavior';" : '',
    ...imported.map((part) => `import { ${part.name} } from '${shared.get(part.key)}';`),
    runs ? "import { start } from './behavior';" : '',
    '', body,
  ].filter((line, i, all) => line || all[i - 1]).join('\n'))
}

const escapeAttribute = (value) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
const attributesText = (node) =>
  node.attrs.filter((a) => !/^on/.test(a.name)).map((a) => ` ${a.name}="${escapeAttribute(a.value)}"`).join('')
const localHead = (node, link) => node.attrs.map((a) => (/^(href|src)$/.test(a.name) ? { ...a, value: link(a.value) } : a))

async function addReactPage(item, { add, shared, isSnapshot }) {
  const { page, html, head, body, imports, parts, link, behavior } = item
  const folder = pageFolder(page, false)
  add(`${folder}/page.tsx`, await pageCode(item, shared, { isSnapshot }))
  if (behavior) add(`${folder}/behavior.js`, behavior.code)
  add(`${folder}/main.tsx`, await tidy(`import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
${imports.map((file) => `import '@/styles/${file}';`).join('\n')}
import ${parts.page.name} from './page';

createRoot(document.body).render(<StrictMode><${parts.page.name} /></StrictMode>);`))
  const headLines = head.childNodes.filter(isElement).map((node) => {
    const text = textOf(node)
    const open = `<${node.tagName}${attributesText({ attrs: localHead(node, link) })}>`
    return '    ' + (/^(meta|link|base)$/.test(node.tagName) ? open : `${open}${node.tagName === 'title' ? text.replace(/&/g, '&amp;').replace(/</g, '&lt;') : text}</${node.tagName}>`)
  })
  add(page, `<!doctype html>
<html${attributesText(html)}>
  <head>
${headLines.join('\n')}
    <script type="module" src="/${folder}/main.tsx"></script>
  </head>
  <body${attributesText(body)}></body>
</html>
`)
}

async function addNextPage(item, { add, shared, isSnapshot }) {
  const { page, html, head, body, imports, parts, behavior, link, note } = item
  const folder = pageFolder(page, true)
  const group = folder.split('/').slice(0, 3).join('/')
  add(`${folder}/page.tsx`, await pageCode(item, shared, { isSnapshot, isClient: true }))
  if (behavior) add(`${folder}/behavior.js`, behavior.code)
  const metadata = {}
  const rest = []
  for (const node of head.childNodes.filter(isElement)) {
    const metaName = attribute(node, 'name')?.toLowerCase()
    if (node.tagName === 'title') metadata.title = textOf(node).trim()
    else if (metaName === 'description') metadata.description = attribute(node, 'content')
    // Next adds these two itself.
    else if (attribute(node, 'charset') !== undefined || (metaName === 'viewport' && /^width=device-width,\s*initial-scale=1(\.0)?$/.test(attribute(node, 'content') ?? ''))) continue
    else rest.push(node)
  }
  const shell = (node, tag) => {
    const copy = { ...node, tagName: tag, childNodes: [], attrs: node.attrs.filter((a) => !/^on/.test(a.name)) }
    return pageComponents({ ...copy, tagName: 'body', attrs: [], childNodes: [copy] }, 'Shell', { spacing: spacingRules([]), link, handler: () => undefined, note }).page.inner.replace(/\s*\/>$/, '')
  }
  const headCode = rest.length
    ? pageComponents({ ...head, tagName: 'body', attrs: [], childNodes: rest }, 'Head', { spacing: spacingRules([]), link, handler: () => undefined, note }).page.inner
    : ''
  const code = `${shell(html, 'html')}>${headCode && `<head>${headCode}</head>`}${shell(body, 'body')}>{children}</body></html>`
  add(`${group}/layout.tsx`, await tidy(`import type { Metadata } from 'next';
import type { ${code.includes('as CSSProperties') ? 'CSSProperties, ' : ''}ReactNode } from 'react';
${imports.map((file) => `import '@/styles/${file}';`).join('\n')}

export const metadata: Metadata = ${JSON.stringify(metadata)};

export default function RootLayout({ children }: { children: ReactNode }) { return ${code}; }`))
}

const IGNORE_FILE = 'node_modules/\n.next/\ndist/\ncompare-report/\nnext-env.d.ts\n*.tsbuildinfo\n.env*.local\n*.log\n'
const REACT = { react: '^19.3.1', 'react-dom': '^19.3.1' }
const TYPES = { '@types/react': '^19.3.0', '@types/react-dom': '^19.3.0', typescript: '~6.0.3' }
const COMPILER = {
  target: 'ES2022', lib: ['dom', 'dom.iterable', 'esnext'], module: 'esnext', moduleResolution: 'bundler', jsx: 'react-jsx',
  strict: true, noEmit: true, allowJs: true, checkJs: false, skipLibCheck: true, isolatedModules: true, esModuleInterop: true, resolveJsonModule: true,
  paths: { '@/*': ['./src/*'] },
}
// Older targets make Next rewrite light-dark(), which breaks themes set on part of a page.
const MODERN_BROWSERS = ['chrome 123', 'edge 123', 'firefox 128', 'safari 17.5']
const packageName = (name) => kebab(name) || 'app'

function reactFiles(name, built) {
  const pages = built.map((p) => p.page)
  const first = pages.includes('index.html') ? '' : ' --open /' + encodeURI(pages[0])
  return {
    'package.json': json({
      name: packageName(name), version: '1.0.0', private: true, type: 'module',
      scripts: { dev: 'vite' + first, build: 'vite build', preview: 'vite preview' + first, typecheck: 'tsc --noEmit' },
      dependencies: REACT,
      devDependencies: { ...TYPES, '@vitejs/plugin-react': '^6.4.0', vite: '^8.4.6' },
    }),
    'vite.config.ts': `import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  resolve: { tsconfigPaths: true },
  build: {
    // Rewriting light-dark() for older browsers breaks themes set on part of a page.
    cssTarget: 'esnext',
    rolldownOptions: { input: ${JSON.stringify(pages)} },
  },
});`,
    'tsconfig.json': json({ compilerOptions: { ...COMPILER, types: ['vite/client'] }, include: ['src', 'vite.config.ts'] }),
    '.gitignore': IGNORE_FILE,
  }
}

function nextFiles(name, built) {
  const redirects = built.map(({ page }) => ({ source: '/' + page, destination: routeOf(page), permanent: false }))
  if (!built.some(({ page }) => page === 'index.html')) redirects.unshift({ source: '/', destination: routeOf(built[0].page), permanent: false })
  return {
    'package.json': json({
      name: packageName(name), version: '1.0.0', private: true,
      scripts: { dev: 'next dev', build: 'next build', start: 'next start', typecheck: 'next typegen && tsc --noEmit' },
      dependencies: { next: '^16.5.3', ...REACT },
      devDependencies: { ...TYPES, '@types/node': '^22.0.0' },
      browserslist: MODERN_BROWSERS,
    }),
    'next.config.ts': `import type { NextConfig } from 'next';

const config: NextConfig = {
  // Scripts from the mockups link to the .html addresses.
  redirects: async () => (${JSON.stringify(redirects)}),
};

export default config;`,
    'tsconfig.json': json({
      compilerOptions: { ...COMPILER, incremental: true, plugins: [{ name: 'next' }] },
      include: ['next-env.d.ts', '**/*.ts', '**/*.tsx', '.next/types/**/*.ts', '.next/dev/types/**/*.ts'],
      exclude: ['node_modules'],
    }),
    '.gitignore': IGNORE_FILE,
  }
}
