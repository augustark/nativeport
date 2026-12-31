import { batch } from './batch/build.js'
import { exportExpo } from './expo.js'
import { linkViews } from './link.js'
import { format } from 'prettier'
import { stylesheets, styleModule } from './styles.js'
import fs from 'node:fs'
import path from 'node:path'
import { analyze } from './analyze.js'
import { components } from './components.js'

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
      'Usage: node cli.js analyze|convert|batch|expo SOURCE NEW_OUTPUT [ELEMENT_HELPER_OR_ENTRY] [SAMPLES]',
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
    console.log(exportExpo(root, out, helper), 'Expo files written to', out)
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
        report.css = { classes: Object.keys(css.styles).length, skipped: css.skipped }
        const dark = stylesheets(Object.fromEntries(sources), true)
        const all = (theme) => ({
          ...theme.styles,
          ...Object.fromEntries(
            Object.entries(theme.selectors).map(([name, s]) => ['$' + name, s]),
          ),
        })
        const sheet = styleModule(all(css), all(dark))
        report.css.shared = sheet.shared
        write(
          'drafts/styles.js',
          await format(sheet.code, { parser: 'babel', semi: false, singleQuote: true }),
        )
        write(
          'drafts/runtime.js',
          fs.readFileSync(new URL('./templates/runtime.js', import.meta.url)),
        )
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
        const nativeLeaves = modules
          .flatMap((m) => [...m.converted, ...m.replacements])
          .filter((f) => f.kind === 'direct').length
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
          nativeLeaves,
          reused,
          empty,
          deferred,
          skipped,
          classes: report.css.classes,
          sharedStyles: report.css.shared,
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
            'Direct views and native leaves are included in the totals above. Reused call sites share an export within the same module.',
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
    write('review.md', table.join('\n') + '\n')
    if (mode === 'batch') batch(out, report, extra[0])
  }
}
