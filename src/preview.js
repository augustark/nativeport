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

function openBrowser(url) {
  const [command, ...args] =
    { win32: ['cmd', '/c', 'start', '', url], darwin: ['open', url] }[process.platform] ?? ['xdg-open', url]
  spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref()
}

// Shows the original site and the converted app side by side. Returns the page address and a stop function.
export async function startPreview({ source, app, siteUrl, shouldOpen = true, log = console.log }) {
  const cli = path.join(app, 'node_modules/expo/bin/cli')
  if (!fs.existsSync(cli)) throw Error(`Install the app's packages first: cd ${app} && npm install`)
  const folder = siteUrl ? undefined : siteFolder(source)
  const site = folder && (await serveFolder(folder))
  const port = await freePort()
  const expo = spawn(process.execPath, [cli, 'start', '--web', '--port', String(port)], {
    cwd: app,
    env: { ...process.env, BROWSER: 'none' },
    stdio: ['ignore', 'inherit', 'inherit'],
  })
  const settings = { original: siteUrl ?? site?.url ?? '', converted: 'http://localhost:' + port }
  let version = 0
  const page = fs.readFileSync(new URL('./templates/preview.html', import.meta.url), 'utf8')
  const viewer = await listen((request, response) => {
    if (request.url === '/state') {
      const routes = fs.readFileSync(path.join(app, 'src/routes.ts'), 'utf8')
      const paths = [...routes.matchAll(/path: '([^']+)'/g)].map((m) => m[1])
      return response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ...settings, version, paths }))
    }
    if (request.url !== '/') return response.writeHead(404).end()
    response.writeHead(200, { 'Content-Type': 'text/html' }).end(page)
  })
  function stop() {
    expo.kill()
    viewer.server.close()
    site?.server.close()
    viewer.server.closeAllConnections()
    site?.server.closeAllConnections()
  }
  expo.once('exit', stop)
  if (!settings.original) log('No index.html found in the source. Pass --url to show your running site.')
  log('Preview:', viewer.url)
  if (shouldOpen) openBrowser(viewer.url)
  return { url: viewer.url, converted: settings.converted, stop, refresh: () => version++ }
}
