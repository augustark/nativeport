import os from 'node:os'
import { batch, gallery } from './batch/build.js'
import { exportExpo } from './expo.js'
import { linkViews } from './link.js'
import { format } from 'prettier'
import { stylesheets, styleModule } from './styles.js'
import fs from 'node:fs'
import path from 'node:path'
import { analyze } from './analyze.js'
import { components } from './components.js'

const NATIVE_FONT = /\.(ttf|otf)$/i
const TEMPLATES = ['runtime.js', 'css.js']

// Without an entry file, the export is a gallery of every converted view.
function exportConversion(root, out, entry) {
  if (entry) return exportExpo(root, out, entry)
  const report = JSON.parse(fs.readFileSync(path.join(root, 'report.json'), 'utf8'))
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'nativeport-entry-'))
  try {
    return gallery(root, report, undefined, work, out).files
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
}

export async function run([mode, source, dest, helper, ...extra]) {
  if (
    !['analyze', 'convert', 'batch', 'expo'].includes(mode) ||
    !source ||
    !dest ||
    extra.length > (mode === 'batch' ? 1 : 0) ||
    (mode === 'batch' && !helper) ||
    (helper && mode === 'analyze')
  )
    throw Error(
      'Usage: nativeport analyze|convert|batch|expo SOURCE NEW_OUTPUT [ELEMENT_HELPER_OR_ENTRY] [SAMPLES]',
    )
  const root = fs.realpathSync(source)
  const out = path.join(
    fs.realpathSync(path.dirname(path.resolve(dest))),
    path.basename(path.resolve(dest)),
  )
  const relative = path.relative(root, out)
  if (!relative || (!path.isAbsolute(relative) && relative.split(path.sep)[0] !== '..'))
    throw Error('Choose an output outside the source tree')
  if (mode === 'expo') {
    console.log(exportConversion(root, out, helper), 'Expo files written to', out)
  } else {
    const report = analyze(root)
    fs.mkdirSync(out)
    function write(name, data) {
      const target = path.join(out, name)
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.writeFileSync(target, data, { flag: 'wx' })
    }
    console.log(report.modules, 'modules', report.tests, 'test files including helpers')
    if (mode === 'convert' || mode === 'batch') {
      write('core/package.json', '{"type":"module","private":true}\n')
      let count = 0,
        skipped = 0,
        empty = 0,
        deferred = 0,
        factories = 0,
        replacements = 0
      if (helper) {
        const sources = Object.entries(report.styles)
          .filter(([, r]) => !r.error)
          .map(([file]) => [file, fs.readFileSync(path.join(root, file), 'utf8')])
        const css = stylesheets(Object.fromEntries(sources))
        const dark = stylesheets(Object.fromEntries(sources), true)
        const fonts = []
        for (const { file, line, family, urls } of css.fonts) {
          const url = urls.find((u) => NATIVE_FONT.test(u) && !/^(https?|data):/.test(u))
          const from = url && path.resolve(root, path.dirname(file), url)
          const isInside = from && !path.relative(root, from).startsWith('..')
          if (!isInside || !fs.existsSync(from)) {
            css.skipped.push({ file, line, reason: '@font-face ' + family + ' needs a local TTF or OTF file' })
            continue
          }
          const name = path.basename(from)
          if (!fonts.some((f) => f.file === name)) write('fonts/' + name, fs.readFileSync(from))
          fonts.push({ family, file: name })
        }
        report.css = {
          rules: css.rules.length,
          skipped: css.skipped,
          notApplicable: css.notApplicable,
          fonts,
        }
        const code = styleModule(css, dark)
        write(
          'drafts/styles.js',
          await format(code, { parser: 'babel', semi: false, singleQuote: true }),
        )
        for (const name of TEMPLATES)
          write('drafts/' + name, fs.readFileSync(new URL('./templates/' + name, import.meta.url)))
      }
      for (const [file, row] of Object.entries(report.files)) {
        const src = path.join(root, file)
        if (row.candidate) write('core/' + file, fs.readFileSync(src))
        if (!helper || row.test || row.issues.some((i) => i.reason.startsWith('analysis failed')))
          continue
        const runtime = path.posix.relative(path.posix.dirname(file), 'runtime.js')
        const base = path.posix.parse(file).name.replace(/page$/i, '')
        const result = components(
          fs.readFileSync(src, 'utf8'),
          helper,
          runtime.startsWith('.') ? runtime : './' + runtime,
          base,
        )
        replacements += result.replacements.length
        factories += result.factories.length
        empty += result.empty.filter((e) => e.status === 'empty').length
        deferred += result.empty.filter((e) => e.status === 'deferred').length
        if (result.converted.length || result.factories.length || result.replacements.length)
          write(
            'drafts/' + file + '.jsx',
            await format(result.output, {
              parser: 'babel',
              semi: false,
              singleQuote: true,
              printWidth: 90,
            }),
          )
        count += result.converted.length
        skipped += result.skipped.length
        const { output, ...details } = result
        if (Object.values(details).some((items) => items.length)) row.elements = details
      }
      if (helper) {
        const links = linkViews(root, report.files, helper)
        for (const [file, code] of Object.entries(links.modules))
          write(
            'bindings/' + file,
            await format(code, { parser: 'babel', semi: false, singleQuote: true }),
          )
        for (const [file, code] of Object.entries(links.screens))
          write(
            'screens/' + file,
            await format(code, { parser: 'babel', semi: false, singleQuote: true }),
          )
        if (links.svg)
          write('drafts/svg.js', fs.readFileSync(new URL('./templates/svg.js', import.meta.url)))
        report.bindings = {
          files: Object.keys(links.modules),
          packages: links.svg ? ['react-native-svg'] : [],
        }
        const modules = Object.values(report.files).flatMap((f) => f.elements ?? [])
        const direct = modules.flatMap((m) => m.factories).filter((f) => f.kind === 'direct').length
        const reused = modules.flatMap((m) => m.reused).length
        const linked = modules.flatMap((m) => m.factories.flatMap((f) => f.linked)).length
        const required = modules.flatMap((m) => m.factories.flatMap((f) => f.required)).length
        report.summary = {
          linked,
          required,
          drafts: count,
          replacements,
          factories,
          direct,
          reused,
          empty,
          deferred,
          skipped,
          losses: modules.flatMap((m) => m.losses).length,
          cssRules: report.css.rules,
          cssSkipped: report.css.skipped.length,
        }
        console.log(report.summary)
      }
    }
    write('report.json', JSON.stringify(report, null, 2) + '\n')
    const table = [
      '# NativePort review',
      '',
      report.modules.candidates + ' of ' + report.modules.total + ' modules are reuse candidates.',
      report.tests.candidates + ' of ' + report.tests.total + ' test files and helpers qualify.',
      '',
      ...(report.summary
        ? [
            Object.entries(report.summary)
              .map(([key, n]) => n + ' ' + key)
              .join(', '),
            '',
            'Empty and deferred elements are excluded from standalone draft counts. See report.json for lines, dependencies and CSS omissions.',
            '',
          ]
        : []),
      ...(report.summary
        ? [
            'Direct views are included in the totals above. Reused call sites share an export within the same module.',
            '',
          ]
        : []),
      'Static checks only. Review runtime behavior before shipping.',
      '',
      '| File | Status | Direct findings or blocked imports | Drafts / factories / empty or deferred / skipped |',
      '|---|---|---|---|',
    ]
    for (const [file, row] of Object.entries(report.files)) {
      const reasons = [...new Set(row.issues.map((i) => i.reason)), ...row.blockedBy]
      const counts = row.elements
        ? [row.elements.converted, row.elements.factories, row.elements.empty, row.elements.skipped]
            .map((a) => a.length)
            .join(' / ')
        : ''
      table.push(
        [
          '',
          file,
          row.candidate ? 'Candidate' : 'Review',
          reasons.join(', ').replaceAll('\n', ' ').replaceAll('|', '/'),
          counts,
          '',
        ].join('|'),
      )
    }
    if (report.bindings) {
      table.push(
        '',
        '## View dependencies',
        '',
        'Linked counts refer to references across views. Review the generated bindings before use.',
        '',
        '| View | Linked | Supply manually |',
        '|---|---|---|',
      )
      for (const row of Object.values(report.files))
        for (const view of row.elements?.factories ?? [])
          table.push(
            '| ' +
              view.name +
              ' | ' +
              view.linked.length +
              ' / ' +
              view.dependencies.length +
              ' | ' +
              (view.required.join(', ') || 'None') +
              ' |',
          )
    }
    if (report.summary) {
      const losses = Object.entries(report.files).flatMap(([file, row]) =>
        [...(row.elements?.losses ?? []), ...(row.elements?.skipped ?? [])].map((l) => ({ file, ...l })),
      )
      const section = (title, rows) =>
        table.push('', '## ' + title, '', ...(rows.length ? rows : ['None']))
      const place = ({ file, line, reason }) =>
        '- ' + file + ':' + line + ' ' + reason.replace(/\s+/g, ' ').slice(0, 160)
      section('Functionality to finish by hand', losses.map(place))
      section('Styles not converted', report.css.skipped.map(place))
    }
    write('review.md', table.join('\n') + '\n')
    if (mode === 'batch') batch(out, report, extra[0])
  }
}
