import fs from 'node:fs'
import path from 'node:path'
import { exportExpo } from '../expo.js'

export function inventory(report) {
  return Object.entries(report.files).flatMap(([file, row]) =>
    (row.elements?.factories ?? []).map(({ name, line, kind, linked, required }) => ({
      id: file + '#' + name,
      file,
      name,
      line,
      kind,
      linked,
      required,
    })),
  )
}
export function batch(out, report, profile) {
  const views = inventory(report)
  const entry = path.join(out, 'catalog')
  fs.mkdirSync(entry)
  const write = (name, code) => fs.writeFileSync(path.join(entry, name), code)
  const imports = views.map(
    ({ file, name }, i) =>
      'import { ' +
      name +
      ' as Screen' +
      i +
      ' } from ' +
      JSON.stringify('native-output/screens/' + file + '.jsx'),
  )
  write(
    'views.js',
    imports.join('\n') +
      '\nexport default [\n' +
      views.map((v, i) => '{...' + JSON.stringify(v) + ', Screen:Screen' + i + '}').join(',\n') +
      '\n]\n',
  )
  write('samples.js', profile ? fs.readFileSync(profile) : 'export default {}\n')
  write('App.jsx', fs.readFileSync(new URL('App.jsx', import.meta.url)))
  const files = exportExpo(out, path.join(out, 'expo'), path.join(entry, 'App.jsx'))
  const config = path.join(out, 'expo', 'app.json')
  const app = JSON.parse(fs.readFileSync(config))
  app.expo.android = { package: 'dev.nativeport.batch' }
  fs.writeFileSync(config, JSON.stringify(app, null, 2) + '\n')
  const data = { modules: new Set(views.map((v) => v.file)).size, views, files }
  fs.writeFileSync(path.join(out, 'batch.json'), JSON.stringify(data, null, 2))
  console.log(views.length, 'views in', data.modules, 'modules exported to', path.join(out, 'expo'))
}
