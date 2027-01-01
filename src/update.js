import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

export const RECORD = 'docs/conversion.json'
const BINARY = /\.(ttf|otf|png|jpe?g|gif|webp)$/i
// Line endings can change when Git checks files out, so they do not count as an edit.
function hash(file, data) {
  const content = BINARY.test(file) ? data : data.toString('utf8').replaceAll('\r\n', '\n')
  return createHash('sha256').update(content).digest('hex').slice(0, 16)
}

export function readRecord(app) {
  const file = path.join(app, RECORD)
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'))
  if (fs.existsSync(app) && fs.readdirSync(app).length)
    throw Error(app + ' already has files that convert did not create. Choose a new or empty folder')
}

// Compares a fresh conversion with the app on disk. Files edited by hand are never overwritten.
export function planUpdate(app, project, record) {
  const plan = { add: [], update: [], remove: [], conflict: [], keep: [], same: [] }
  const files = {}
  const known = record?.files ?? {}
  const onDisk = (name) => {
    const file = path.join(app, name)
    return fs.existsSync(file) ? hash(name, fs.readFileSync(file)) : undefined
  }
  for (const [name, { data, isStarter }] of project) {
    const next = hash(name, data)
    const current = onDisk(name)
    files[name] = next
    const isDeletedStarter = isStarter && current === undefined && known[name]
    if (isDeletedStarter) files[name] = known[name]
    else if (current === undefined) plan.add.push(name)
    else if (current === next) plan.same.push(name)
    else if (current === known[name]) plan.update.push(name)
    else {
      files[name] = known[name]
      plan[isStarter || known[name] === next ? 'keep' : 'conflict'].push(name)
    }
  }
  for (const name of Object.keys(known)) {
    if (project.has(name)) continue
    const current = onDisk(name)
    if (current === known[name]) plan.remove.push(name)
    else if (current !== undefined) {
      plan.conflict.push(name)
      files[name] = known[name]
    }
  }
  return { plan, files }
}

export function applyUpdate(app, project, plan, record) {
  for (const name of [...plan.add, ...plan.update]) {
    const file = path.join(app, name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, project.get(name).data)
  }
  for (const name of plan.remove) {
    fs.rmSync(path.join(app, name))
    let folder = path.dirname(path.join(app, name))
    while (folder !== app && !fs.readdirSync(folder).length) {
      fs.rmdirSync(folder)
      folder = path.dirname(folder)
    }
  }
  fs.mkdirSync(path.join(app, 'docs'), { recursive: true })
  fs.writeFileSync(path.join(app, RECORD), JSON.stringify(record, null, 2) + '\n')
}
