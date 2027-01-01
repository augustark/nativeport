import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import path from 'node:path'
import { spawn } from 'node:child_process'

const HOST = '127.0.0.1'
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
}
const SITE_FOLDERS = ['.', 'public', 'app', 'src', 'web', 'dist']

function listen(handler) {
  const server = http.createServer(handler)
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, HOST, () => resolve({ server, url: `http://${HOST}:${server.address().port}` }))
  })
}
async function freePort() {
  const probe = net.createServer()
  await new Promise((resolve) => probe.listen(0, HOST, resolve))
  const { port } = probe.address()
  await new Promise((resolve) => probe.close(resolve))
  return port
}
export function siteFolder(source) {
  const found = SITE_FOLDERS.find((dir) => fs.existsSync(path.join(source, dir, 'index.html')))
  return found && path.join(source, found)
}
export const serveFolder = (folder) =>
  listen((request, response) => {
    const { pathname } = new URL(request.url, 'http://localhost')
    let file
    try {
      file = path.join(folder, decodeURIComponent(pathname))
    } catch {
      return response.writeHead(400).end()
    }
    const relative = path.relative(folder, file)
    if (relative.startsWith('..') || relative.split(path.sep).some((part) => part.startsWith('.')))
      return response.writeHead(404).end()
    if (pathname.endsWith('/')) file = path.join(file, 'index.html')
    fs.readFile(file, (error, data) => {
      if (error) return response.writeHead(404).end('Not found')
      const type = TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream'
      response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(data)
    })
  })

const APPS = {
  expo: { bin: 'expo/bin/cli', dev: (port) => ['start', '--web', '--port', port] },
  react: { bin: 'vite/bin/vite.js', dev: (port) => ['--host', 'localhost', '--port', port, '--strictPort'], build: ['build'], serve: (port) => ['preview', '--host', 'localhost', '--port', port, '--strictPort'] },
  next: { bin: 'next/dist/bin/next', dev: (port) => ['dev', '--port', port], build: ['build'], serve: (port) => ['start', '--port', port] },
}
function runTool(app, kind, args, stdio) {
  const bin = path.join(app, 'node_modules', APPS[kind].bin)
  if (!fs.existsSync(bin)) throw Error(`Install the app's packages first: cd ${app} && npm install`)
  // Vite refuses to serve files from a Windows short path such as NEOFRA~1.
  return spawn(process.execPath, [fs.realpathSync.native(bin), ...args], { cwd: fs.realpathSync.native(app), env: { ...process.env, BROWSER: 'none' }, stdio })
}
export async function startApp(app, kind, mode, stdio = ['ignore', 'inherit', 'inherit']) {
  const port = await freePort()
  const child = runTool(app, kind, APPS[kind][mode](String(port)), stdio)
  return { child, url: 'http://localhost:' + port }
}
export async function buildApp(app, kind) {
  const child = runTool(app, kind, APPS[kind].build, ['ignore', 'pipe', 'pipe'])
  let output = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => (output += data))
  const code = await new Promise((resolve) => child.once('exit', resolve))
  if (code) throw Error('The app does not build:\n' + output.trim())
}

function openBrowser(url) {
  const [command, ...args] =
    { win32: ['cmd', '/c', 'start', '', url], darwin: ['open', url] }[process.platform] ?? ['xdg-open', url]
  spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref()
}

// Shows the original site and the converted app side by side. Returns the page address and a stop function.
export async function startPreview({ source, app, kind = 'expo', siteUrl, shouldOpen = true, log = console.log }) {
  const isWeb = kind !== 'expo'
  const folder = siteUrl ? undefined : isWeb ? source : siteFolder(source)
  const site = folder && (await serveFolder(folder))
  const { child, url } = await startApp(app, kind, 'dev').catch((error) => {
    site?.server.close()
    throw error
  })
  const settings = { original: siteUrl ?? site?.url ?? '', converted: url, kind }
  let version = 0
  let status = 'Converted'
  const record = () => JSON.parse(fs.readFileSync(path.join(app, 'docs/conversion.json'), 'utf8'))
  const codeFiles = () => Object.keys(record().files).filter((file) => /^src\/.*\.(tsx?|jsx?|css)$/.test(file))
  function screens() {
    if (isWeb) return { pages: record().views.map((view) => ({ title: view.page, original: '/' + encodeURI(view.page), converted: view.url })), files: codeFiles() }
    const routes = fs.readFileSync(path.join(app, 'src/routes.ts'), 'utf8')
    const paths = ['/', ...[...routes.matchAll(/path: '([^']+)'/g)].map((m) => m[1])]
    return { pages: paths.map((path) => ({ title: path === '/' ? 'All screens' : path.slice(1), original: '', converted: path })), files: codeFiles() }
  }
  const page = fs.readFileSync(new URL('./templates/preview.html', import.meta.url), 'utf8')
  const viewer = await listen((request, response) => {
    if (request.url === '/state') {
      return response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ...settings, version, status, ...screens() }))
    }
    if (request.url.startsWith('/code?')) {
      const file = new URL(request.url, 'http://localhost').searchParams.get('file')
      if (!codeFiles().includes(file)) return response.writeHead(404).end()
      return response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end(fs.readFileSync(path.join(app, file)))
    }
    if (request.url !== '/') return response.writeHead(404).end()
    response.writeHead(200, { 'Content-Type': 'text/html' }).end(page)
  })
  function stop() {
    child.kill()
    viewer.server.close()
    site?.server.close()
    viewer.server.closeAllConnections()
    site?.server.closeAllConnections()
  }
  child.once('exit', stop)
  if (!settings.original) log('No index.html found in the source. Pass --url to show your running site.')
  log('Preview:', viewer.url)
  if (shouldOpen) openBrowser(viewer.url)
  const refresh = () => {
    version++
    status = 'Converted at ' + new Date().toLocaleTimeString()
  }
  const fail = (error) => (status = 'Not converted: ' + error.message)
  return { url: viewer.url, converted: settings.converted, stop, refresh, fail }
}
