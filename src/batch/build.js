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
function writeFonts(out, expo, fonts) {
  if (!fonts.length) return
  fs.cpSync(path.join(out, 'fonts'), path.join(expo, 'assets/fonts'), { recursive: true })
  const rows = fonts.map(
    ({ family, file }) =>
      '  ' + JSON.stringify(family) + ': require(' + JSON.stringify('../assets/fonts/' + file) + '),',
  )
  fs.writeFileSync(path.join(expo, 'src/fonts.js'), ['export default {', ...rows, '}', ''].join('\n'))
}
// Builds an Expo gallery of every converted view. `entry` holds the generated gallery source.
export function gallery(out, report, profile, entry, expo) {
  const views = inventory(report)
  fs.mkdirSync(entry, { recursive: true })
  const write = (name, code) => fs.writeFileSync(path.join(entry, name), code)
  const imports = views.map(
    ({ file, name }, i) =>
      `import { ${name} as Screen${i} } from ${JSON.stringify('native-output/screens/' + file + '.jsx')}`,
  )
  const rows = views.map((v, i) => `{...${JSON.stringify(v)}, Screen:Screen${i}}`)
  write('views.js', imports.join('\n') + '\nexport default [\n' + rows.join(',\n') + '\n]\n')
  write('samples.js', profile ? fs.readFileSync(profile) : 'export default {}\n')
  write('fonts.js', 'export default {}\n')
  write('App.jsx', fs.readFileSync(new URL('App.jsx', import.meta.url)))
  const files = exportExpo(out, expo, path.join(entry, 'App.jsx'))
  writeFonts(out, expo, report.css?.fonts ?? [])
  const config = path.join(expo, 'app.json')
  const app = JSON.parse(fs.readFileSync(config))
  app.expo.android = { package: 'dev.nativeport.batch' }
  fs.writeFileSync(config, JSON.stringify(app, null, 2) + '\n')
  return { modules: new Set(views.map((v) => v.file)).size, views, files }
}
export function batch(out, report, profile) {
  const entry = path.join(out, 'catalog')
  fs.mkdirSync(entry)
  const data = gallery(out, report, profile, entry, path.join(out, 'expo'))
  fs.writeFileSync(path.join(out, 'batch.json'), JSON.stringify(data, null, 2))
  console.log(data.views.length, 'views in', data.modules, 'modules exported to', path.join(out, 'expo'))
}
