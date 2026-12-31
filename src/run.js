import fs from 'node:fs'
import path from 'node:path'
import { analyze } from './analyze.js'
import { buildProject } from './project.js'
import { applyUpdate, planUpdate, readRecord } from './update.js'
import { startPreview } from './preview.js'

const SETTLE_MS = 250
const LABELS = {
  add: 'Add',
  update: 'Update',
  remove: 'Remove',
  conflict: 'Conflict, your version kept',
  keep: 'Edited by you, kept',
}
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`

function resolveFolders(source, dest) {
  const root = fs.realpathSync(source)
  if (!fs.statSync(root).isDirectory()) throw Error(source + ' is not a folder')
  const parent = path.dirname(path.resolve(dest))
  if (!fs.existsSync(parent)) throw Error('Create the parent folder first: ' + parent)
  const target = path.join(fs.realpathSync(parent), path.basename(path.resolve(dest)))
  const relative = path.relative(root, target)
  if (!relative || (!path.isAbsolute(relative) && relative.split(path.sep)[0] !== '..'))
    throw Error('Choose an app folder outside the source folder')
  return { root, target }
}
function appName(root, target, chosen, record) {
  if (chosen ?? record?.name) return chosen ?? record.name
  const manifest = path.join(root, 'package.json')
  const name = fs.existsSync(manifest) && JSON.parse(fs.readFileSync(manifest, 'utf8')).name
  return (name || path.basename(target)).replace(/^@[^/]+\//, '')
}
const listErrors = (files) => Object.entries(files).map(([file, error]) => `  ${file}: ${error}`).join('\n')
// A half-finished edit in the source must not remove the files that were converted from it earlier.
function refuseNewErrors(unreadable, record) {
  if (!record) return
  const fresh = Object.entries(unreadable).filter(([file]) => !record.unreadable?.includes(file))
  if (fresh.length) throw Error('Fix these source files first. The app was not changed.\n' + listErrors(Object.fromEntries(fresh)))
}
async function prepare(source, dest, options) {
  const { root, target } = resolveFolders(source, dest)
  const record = readRecord(target)
  const name = appName(root, target, options.name, record)
  const samples = options.samples && fs.readFileSync(options.samples, 'utf8')
  const built = await buildProject(root, { name, helper: options.helper ?? record?.helper, samples })
  refuseNewErrors(built.unreadable, record)
  // Without --samples, the file from an earlier run stays as it is.
  if (record && !samples && fs.existsSync(path.join(target, 'src/samples.ts')))
    built.project.get('src/samples.ts').data = fs.readFileSync(path.join(target, 'src/samples.ts'), 'utf8')
  const { plan, files } = planUpdate(target, built.project, record)
  const next = { name, helper: built.helper, summary: built.summary, views: built.views, unreadable: Object.keys(built.unreadable), files }
  return { root, target, plan, next, ...built, isNew: !record }
}
function describe(plan, isDetailed) {
  for (const [kind, label] of Object.entries(LABELS)) {
    if (!plan[kind].length) continue
    console.log(`${label}: ${plural(plan[kind].length, 'file')}`)
    if (isDetailed || kind === 'conflict') for (const name of plan[kind]) console.log('  ' + name)
  }
  if (plan.conflict.length)
    console.log('To take the new version of a conflicting file, delete yours and convert again.')
}

export async function convert(source, dest, options = {}) {
  const { target, project, plan, next, summary, isNew, unreadable } = await prepare(source, dest, options)
  applyUpdate(target, project, plan, next)
  if (isNew) {
    console.log(`Created ${target}`)
    console.log(`${plural(summary.screens, 'screen')}, ${plural(summary.views, 'view')}, ${plural(summary.utils, 'logic module')}`)
    if (Object.keys(unreadable).length) console.log('Skipped, could not be read:\n' + listErrors(unreadable))
    console.log('Read docs/conversion.md for what is left, then run npm install and npm start in the app.')
  } else if (plan.add.length + plan.update.length + plan.remove.length + plan.conflict.length) describe(plan)
  else console.log('Already up to date')
  return { target, plan, summary }
}
export async function diff(source, dest, options = {}) {
  const { plan } = await prepare(source, dest, options)
  const count = plan.add.length + plan.update.length + plan.remove.length + plan.conflict.length
  if (count) describe(plan, true)
  else console.log('No changes')
  return plan
}
// Converts again after each save. A mistake in the source is reported and the app stays as it was.
export function watch(source, dest, options = {}, onUpdate = () => {}) {
  let timer,
    running = Promise.resolve()
  const update = () => {
    running = running
      .then(() => convert(source, dest, options))
      .then(onUpdate)
      .catch((error) => console.error('Not converted:', error.message))
  }
  const watcher = fs.watch(source, { recursive: true }, (_, file) => {
    if (/(^|[\\/])(node_modules|\.[^\\/]+)([\\/]|$)/.test(file ?? '')) return
    clearTimeout(timer)
    timer = setTimeout(update, SETTLE_MS)
  })
  console.log('Watching', source)
  return () => {
    clearTimeout(timer)
    watcher.close()
  }
}
export async function preview(source, dest, options = {}) {
  await convert(source, dest, options)
  const { root, target } = resolveFolders(source, dest)
  const session = await startPreview({ source: root, app: target, siteUrl: options.url, shouldOpen: !options['no-open'] })
  const stopWatching = watch(source, dest, options, session.refresh)
  return {
    ...session,
    stop() {
      stopWatching()
      session.stop()
    },
  }
}
export function check(source, dest) {
  const { modules, tests, files } = analyze(fs.realpathSync(source))
  const rows = Object.entries(files).filter(([, row]) => !row.test)
  const lines = [
    '# Source check',
    '',
    `${modules.candidates} of ${modules.total} modules and ${tests.candidates} of ${tests.total} test files work without a browser.`,
    '',
    '| Module | Ready | Browser features or blocked imports |',
    '| --- | --- | --- |',
    ...rows.map(([file, row]) => {
      const reasons = [...new Set(row.issues.map((i) => i.reason)), ...row.blockedBy]
      return `| ${file} | ${row.candidate ? 'Yes' : 'No'} | ${reasons.join(', ').replace(/[|\n]/g, ' ')} |`
    }),
    '',
  ]
  console.log(lines[2])
  if (!dest) return console.log('Add a file name to save the full list, such as check.md')
  fs.writeFileSync(dest, lines.join('\n'), { flag: 'wx' })
  console.log('Saved', dest)
}
