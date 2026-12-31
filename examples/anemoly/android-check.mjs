import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { setTimeout as pause } from 'node:timers/promises'
import assert from 'node:assert/strict'
const serial = process.argv[2]
const output = process.argv[3] || 'phase-9/results'
if (!/^emulator-\d+$/.test(serial))
  throw Error('Pass an emulator serial from adb devices')
const pkg = 'dev.nativeport.preview'
const adb = (...args) =>
  execFileSync('adb', ['-s', serial, ...args], {
    timeout: 45000,
    maxBuffer: 20000000,
  })
const shell = (...args) =>
  adb('shell', ...args)
    .toString()
    .trim()
assert.equal(shell('getprop', 'ro.kernel.qemu'), '1')
assert.match(shell('pm', 'path', pkg), /package:/)
fs.mkdirSync(output)
const steps = []
const save = (file, data) => fs.writeFileSync(output + '/' + file, data)
const [width, height] = shell('wm', 'size')
  .match(/\d+x\d+/g)
  .at(-1)
  .split('x')
  .map(Number)
let nodes = []
async function read() {
  await pause(350)
  const xml = adb('exec-out', 'uiautomator', 'dump', '/dev/tty').toString()
  nodes = Array.from(xml.matchAll(/<node [^>]+>/g), ([tag]) =>
    Object.fromEntries(
      Array.from(tag.matchAll(/([\w-]+)="([^"]*)"/g), ([, k, v]) => [k, v]),
    ),
  ).filter((n) => n.package === pkg)
}
const find = (re) =>
  nodes.find((n) => re.test(n.text) || re.test(n['content-desc']))
async function expect(re, scroll = false) {
  if (scroll && find(re)) return find(re)
  for (let i = 0; i < 7; i++) {
    await read()
    if (find(re)) return find(re)
    if (scroll && nodes.length)
      shell(
        'input',
        'swipe',
        String(width / 2),
        String(Math.round(height * 0.73)),
        String(width / 2),
        String(Math.round(height * 0.25)),
        '350',
      )
  }
  throw Error(
    'Missing ' +
      re +
      ' in ' +
      nodes
        .map((n) => n.text || n['content-desc'])
        .filter(Boolean)
        .join('|')
        .slice(0, 360),
  )
}
function tap(n) {
  const [x, y, u, v] = n.bounds.match(/\d+/g).map(Number)
  shell(
    'input',
    'tap',
    String(Math.floor((x + u) / 2)),
    String(Math.floor((y + v) / 2)),
  )
}
function capture(name) {
  assert.ok(nodes.length)
  save(name + '.png', adb('exec-out', 'screencap', '-p'))
  steps.push(name)
  console.log(name)
}
let passed = false
function collectLogs() {
  const pid = shell('pidof', pkg + ' || true')
  if (pid)
    save(
      steps.length + '-app.log',
      adb(
        'logcat',
        '-d',
        '--pid=' + pid,
        '-t',
        '300',
        'ReactNativeJS:W',
        'AndroidRuntime:E',
        '*:S',
      ),
    )
}
function launch() {
  shell('am', 'start', '-S', '-W', '-n', pkg + '/.MainActivity')
}
try {
  launch()
  await expect(/70\.0/)
  assert.ok(find(/7-day average|Weight in kg over/))
  capture('overview')
  tap(await expect(/Edit today/, true))
  const field = await expect(/Weight in kg$|^70$/)
  tap(field)
  await pause(500)
  shell('input', 'keyevent', 'KEYCODE_MOVE_END', 'KEYCODE_DEL', 'KEYCODE_DEL')
  shell('input', 'text', '0')
  await expect(/Enter 1 to 999/)
  assert.equal(find(/Save sample/).enabled, 'false')
  shell('input', 'keyevent', 'KEYCODE_DEL')
  shell('input', 'text', '69.8')
  await expect(/69\.8/)
  capture('edit')
  tap(find(/Save sample/))
  await expect(/69\.8/)
  assert.ok(!find(/Save sample/))
  capture('updated')
  tap(await expect(/^History$/, true))
  await expect(/History.*Sample data/)
  assert.ok(find(/69\.8/))
  capture('history')
  tap(await expect(/^Patterns$/, true))
  await expect(/Normal weight/)
  capture('patterns')
  tap(await expect(/^Overview$/, true))
  await expect(/69\.8/)
  collectLogs()
  launch()
  await expect(/70\.0/)
  passed = true
  steps.push('sample reset on restart')
} finally {
  collectLogs()
  save(
    'results.json',
    JSON.stringify(
      { passed, serial, api: shell('getprop', 'ro.build.version.sdk'), steps },
      null,
      2,
    ),
  )
}
