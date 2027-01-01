import fs from 'node:fs'
import path from 'node:path'
import { parse } from '@babel/parser'
import { format } from 'prettier'
import { analyze } from './analyze.js'
import { components } from './components.js'
import { findHelper } from './helper.js'
import { importPath, layoutFor } from './layout.js'
import { linkViews } from './link.js'
import { conversionNotes } from './notes.js'
import { starterFiles } from './starter.js'
import { stylesheets, styleModule } from './styles.js'

const { posix } = path
const NATIVE_FONT = /\.(ttf|otf)$/i
const DOM = { 'index.js': 'src/dom/index.ts', 'css.js': 'src/dom/css.ts', 'svg.js': 'src/dom/svg.ts' }
// The source has no types. Remove the line in a file once it is typed.
const UNTYPED = '// @ts-nocheck\n'
const template = (name) => fs.readFileSync(new URL('./templates/' + name, import.meta.url), 'utf8')
const tidy = (code, parser = 'babel-ts') => format(code, { parser, singleQuote: true, printWidth: 100 })

export function rewriteImports(code, change) {
  const sources = parse(code, { sourceType: 'module', plugins: ['jsx'] }).program.body.flatMap(
    (node) => node.source ?? [],
  )
  for (const { value, start, end } of sources.reverse()) {
    const next = change(value)
    if (next !== value) code = code.slice(0, start) + `'${next}'` + code.slice(end)
  }
  return code
}

function readFonts(root, css) {
  const fonts = []
  for (const { file, line, family, urls } of css.fonts) {
    const url = urls.find((u) => NATIVE_FONT.test(u) && !/^(https?|data):/.test(u))
    const from = url && path.resolve(root, path.dirname(file), url)
    const isInside = from && !path.relative(root, from).startsWith('..')
    if (isInside && fs.existsSync(from)) fonts.push({ family, from, file: path.basename(from) })
    else css.skipped.push({ file, line, reason: '@font-face ' + family + ' needs a local TTF or OTF file' })
  }
  return fonts
}

function convertModules(root, files, helper, options = () => ({})) {
  for (const [file, row] of Object.entries(files)) {
    if (row.test || row.issues.some((i) => i.reason.startsWith(FAILED))) continue
    const prefix = posix.parse(file).name.replace(/page$/i, '')
    const code = fs.readFileSync(path.join(root, file), 'utf8')
    const result = components(code, helper, '@/dom', prefix, options(row))
    const { output, viewCode, pieceCode, ...details } = result
    const hasDetails = Object.values(details).some((items) => items.length)
    row.elements = hasDetails ? details : undefined
    row.code = { viewCode, pieceCode }
  }
}

// Builds the whole Expo project in memory: path -> { data, isStarter }.
// Starter files are a first version for the developer to own, so later updates leave edits alone.
export async function buildProject(root, { name, helper: chosen, samples }) {
  const report = analyze(root)
  const unreadable = unreadableFiles(report)
  const found = findHelper(root, report.files)
  const helper = chosen ?? found.name
  if (!helper && found.ranked.length) {
    const options = found.ranked.slice(0, 5).map((r) => `${r.name} (${r.uses} calls)`)
    throw Error('Several functions look like the element helper: ' + options.join(', ') + '. Choose one with --helper NAME')
  }
  const css = stylesheets(readStyles(root, report))
  const dark = stylesheets(readStyles(root, report), true)
  const fonts = readFonts(root, css)
  let links = { modules: {}, svg: false, names: new Map(), missing: {} }
  if (helper) {
    convertModules(root, report.files, helper)
    const layout = layoutFor(report.files)
    links = linkViews(root, report.files, helper, layout.places)
    // The second pass wires each view to the helpers that the first pass could link.
    const linked = new Map(
      Object.values(report.files).flatMap((row) =>
        (row.elements?.factories ?? []).map((view) => [view, view.linked]),
      ),
    )
    convertModules(root, report.files, helper, (row) => ({
      linked: new Map((row.elements?.factories ?? []).map((v) => [v.name, linked.get(v)])),
    }))
  }
  const { places, testPlace } = layoutFor(report.files)
  const runnableTests = findRunnableTests(root, report.files, links.names)
  const project = new Map()
  const add = (target, data, isStarter = false) => project.set(target, { data, isStarter })
  const addCode = async (target, code) => add(target, UNTYPED + (await tidy(code)))

  for (const [file, row] of Object.entries(report.files)) {
    const place = places.get(file)
    if (row.candidate || runnableTests.has(file)) {
      const target = place?.helpers ?? testPlace(file)
      const code = rewriteImports(fs.readFileSync(path.join(root, file), 'utf8'), (value) => {
        if (!value.startsWith('.')) return value
        const source = posix.join(posix.dirname(file), value)
        return importPath(target, places.get(source)?.helpers ?? testPlace(source))
      })
      if (row.test) add(target, code)
      else add(target, UNTYPED + code)
      continue
    }
    if (place?.views) await addCode(place.views, row.code.viewCode)
    if (place?.pieces) await addCode(place.pieces, row.code.pieceCode)
    if (links.modules[file]) await addCode(place.helpers, links.modules[file])
  }
  const localImports = { './styles.js': '@/theme', './css.js': './css', './runtime.js': './index' }
  for (const [source, target] of Object.entries(DOM))
    if (source !== 'svg.js' || links.svg)
      await addCode(target, rewriteImports(template('dom/' + source), (value) => localImports[value] ?? value))
  await addCode('src/theme.ts', styleModule(css, dark))
  for (const font of fonts) add('assets/fonts/' + font.file, fs.readFileSync(font.from))

  const views = Object.entries(report.files).flatMap(([file, row]) =>
    (row.elements?.factories ?? []).map((view) => ({
      id: file + '#' + view.name,
      file: places.get(file).views,
      name: view.name,
      line: view.line,
      inputs: view.inputs,
      required: view.required ?? [],
    })),
  )
  const details = { name, places, views, fonts, hasTests: [...project.keys()].some((p) => p.startsWith('tests/')) }
  for (const [target, code] of Object.entries(starterFiles(details, samples)))
    add(target, /\.tsx?$/.test(target) ? await tidy(code) : code, true)
  const modules = Object.values(report.files).flatMap((row) => row.elements ?? [])
  const total = (pick) => modules.reduce((sum, m) => sum + pick(m).length, 0)
  const summary = {
    screens: [...places.values()].filter((p) => p.isScreen).length,
    views: views.length,
    pieces: total((m) => m.converted) + total((m) => m.replacements),
    utils: [...project.keys()].filter((target) => target.startsWith('src/utils/')).length,
    viewsMissingHelpers: views.filter((v) => v.required.length).length,
    lostElements: total((m) => m.skipped),
    lostBehaviors: total((m) => m.losses),
    unconvertedViews: total((m) => m.factorySkips),
    lostStyles: css.skipped.length,
  }
  add('docs/conversion.md', conversionNotes({ report, css, views, places, summary, helper, missing: links.missing }))
  return { project, helper, views, summary, unreadable }
}
// Tests run when they need no browser and every name they import was converted.
function findRunnableTests(root, files, names) {
  const verdicts = new Map()
  function isRunnable(file) {
    if (files[file]?.candidate) return true
    if (!files[file]?.test) return false
    if (verdicts.has(file)) return verdicts.get(file)
    verdicts.set(file, true)
    const code = fs.readFileSync(path.join(root, file), 'utf8')
    const imports = files[file].issues.length
      ? []
      : parse(code, { sourceType: 'module', plugins: ['jsx'] }).program.body.filter((node) => node.source?.value.startsWith('.'))
    const verdict =
      !files[file].issues.length &&
      imports.every(({ source, specifiers }) => {
        const target = posix.join(posix.dirname(file), source.value)
        const isConverted = specifiers?.length && specifiers.every((s) => names.get(target)?.has(s.imported?.name))
        return isConverted || isRunnable(target)
      })
    verdicts.set(file, verdict)
    return verdict
  }
  return new Set(Object.keys(files).filter((file) => files[file].test && isRunnable(file)))
}
const FAILED = 'analysis failed: '
const unreadableFiles = ({ files, styles }) =>
  Object.fromEntries([
    ...Object.entries(files).flatMap(([file, row]) =>
      row.issues.filter((i) => i.reason.startsWith(FAILED)).map((i) => [file, i.reason.slice(FAILED.length)]),
    ),
    ...Object.entries(styles).flatMap(([file, { error }]) => (error ? [[file, error]] : [])),
  ])
function readStyles(root, report) {
  return Object.fromEntries(
    Object.entries(report.styles)
      .filter(([, sheet]) => !sheet.error)
      .map(([file]) => [file, fs.readFileSync(path.join(root, file), 'utf8')]),
  )
}
