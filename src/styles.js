import { tokensFor, font } from './tokens.js'
import postcss from 'postcss'

const dimensions =
  /^(width|height|(min|max)(Width|Height)|fontSize|lineHeight|letterSpacing|borderRadius|borderWidth|top|bottom|left|right|gap|columnGap|rowGap|(margin|padding)(Left|Right|Top|Bottom)?)$/
const enums = {
  display: ['none', 'flex'],
  flexDirection: ['row', 'column', 'row-reverse', 'column-reverse'],
  flexWrap: ['wrap', 'nowrap', 'wrap-reverse'],
  position: ['absolute', 'relative'],
  alignItems: ['center', 'stretch', 'flex-start', 'flex-end', 'baseline'],
  justifyContent: [
    'center',
    'flex-start',
    'flex-end',
    'space-between',
    'space-around',
    'space-evenly',
  ],
  textAlign: ['left', 'right', 'center', 'justify'],
  fontStyle: ['normal', 'italic'],
  overflow: ['hidden', 'visible', 'scroll'],
}
function length(value, percent) {
  const match = /^(-?(?:\d*\.)?\d+)(px|rem|%)?$/.exec(value)
  if (!match) return
  const n = Number(match[1])
  if (match[2] === '%') return percent ? value : undefined
  if (!match[2] && n !== 0) return
  return match[2] === 'rem' ? n * 16 : n
}
function convert(key, v) {
  if (dimensions.test(key))
    return length(v, /^(width|height|margin|padding|top|bottom|left|right|min|max)/.test(key))
  if (/^(opacity|flex|flexGrow|flexShrink|zIndex)$/.test(key) && /^-?\d*\.?\d+$/.test(v))
    return Number(v)
  if (
    /^(color|backgroundColor|borderColor)$/.test(key) &&
    /^(#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})|transparent|white|black|red|blue|green)$/i.test(v)
  )
    return v
  if (key === 'fontWeight' && /^(normal|bold|[1-9]00)$/.test(v)) return v
  if (Object.hasOwn(enums, key) && enums[key].includes(v)) return v
}
export function stylesheets(sources, dark = false) {
  const styles = Object.create(null),
    skipped = []
  const roots = Object.entries(sources).map(([file, code]) => [file, postcss.parse(code)])
  const resolve = tokensFor(
    roots.map(([, root]) => root),
    dark,
  )
  const selectors = Object.create(null),
    relativeSizes = []
  const scopedColors = []
  const colorTargets = []
  for (const [file, root] of roots) {
    for (const rule of root.nodes) {
      if (rule.type === 'comment') continue
      const skip = (node, reason) => skipped.push({ file, line: node.source.start.line, reason })
      if (rule.type !== 'rule') {
        skip(rule, '@' + rule.name)
        continue
      }
      const classes = rule.selectors
        .filter((s) => /^\.[a-zA-Z_][\w-]*$/.test(s))
        .map((s) => s.slice(1))
      const selectorsList = rule.selectors.flatMap((s) => {
        const suffix = /^(\.[\w-]+) :is\(([^()]+)\)$/.exec(s)
        if (suffix) return suffix[2].split(',').map((child) => suffix[1] + ' ' + child.trim())
        const group = /^:is\(([^()]+)\) (\.[\w-]+)$/.exec(s)
        return group ? group[1].split(',').map((p) => p.trim() + ' ' + group[2]) : [s]
      })
      const extra = selectorsList.filter((s) =>
        /^(?:body|p|h[1-6]|small|strong|span|label|button|input|textarea|li|ul|(?:\.[\w-]+)(?: > | |\.)(?:\.?[\w-]+)(?:\.[\w-]+)?)$/.test(
          s,
        ),
      )
      if (rule.selector === ':root') continue
      if (classes.length + extra.length !== selectorsList.length) skip(rule, rule.selector)
      if (!classes.length && !extra.length) continue
      for (const d of rule.nodes) {
        if (d.type === 'comment') continue
        if (d.type !== 'decl' || d.important) {
          skip(d, 'nested or important')
          continue
        }
        const key = d.prop.replace(/-([a-z])/g, (_, c) => c.toUpperCase())
        const v = resolve(d.value.trim())
        if (d.prop.startsWith('--') && /^#[0-9a-f]{6}$/i.test(v))
          for (const name of classes) scopedColors.push([name, d.prop, v])
        if (key === 'color' && /^var\(--[\w-]+\)$/.test(d.value))
          for (const name of classes) colorTargets.push([name, d.value.slice(4, -1)])
        let patch = {}
        if (key === 'font' && font(v)) patch = font(v)
        else if (key === 'fontFamily')
          patch = { fontFamily: v.split(',')[0].trim().replace(/["']/g, '') }
        else if (key === 'fontSize' && /^[.\d]+em$/.test(v) && extra.length && !classes.length) {
          for (const selector of extra) {
            relativeSizes.push({ selector, scale: parseFloat(v), file, line: d.source.start.line })
          }
          continue
        } else if (key === 'letterSpacing' && /^-?[.\d]+em$/.test(v))
          patch = { letterSpacing: parseFloat(v) * (styles[classes[0]]?.fontSize ?? 16) }
        else if (key === 'background' && v === 'none') patch = { backgroundColor: 'transparent' }
        else if (key === 'background' && convert('backgroundColor', v))
          patch = { backgroundColor: v }
        else if (
          ['stroke', 'fill', 'strokeLinejoin', 'strokeLinecap', 'strokeDasharray'].includes(key) &&
          !v.includes('(')
        )
          patch = { [key]: v }
        else if (key === 'strokeWidth' && Number.isFinite(Number(v)))
          patch = { strokeWidth: Number(v) }
        else if (
          key === 'gridTemplateColumns' &&
          /^([.\d]+(?:px|rem)) repeat\(\d+, minmax\(0, 1fr\)\)$/.test(v)
        )
          patch = {
            gridLabel: length(v.split(' ')[0]),
            gridColumns: Number(v.match(/repeat\((\d+)/)[1]),
          }
        else if (key === 'display' && v === 'flex')
          patch = { display: 'flex', flexDirection: 'row' }
        else if (
          key === 'gap' &&
          v.includes(' ') &&
          v.split(/\s+/).length === 2 &&
          v.split(/\s+/).every((x) => length(x) !== undefined)
        ) {
          const [rowGap, columnGap] = v.split(/\s+/).map((x) => length(x))
          patch = { rowGap, columnGap }
        } else if (/^(padding|margin)$/.test(key)) {
          const values = v.split(/\s+/).map((x) => length(x, true))
          if (values.length > 4 || values.includes(undefined)) {
            skip(d, d.toString())
            continue
          }
          const [t, r = t, b = t, l = r] = values
          patch = { [key + 'Top']: t, [key + 'Right']: r, [key + 'Bottom']: b, [key + 'Left']: l }
        } else {
          const value = convert(key, v)
          if (value === undefined) {
            skip(d, d.toString())
            continue
          }
          patch[key] = value
        }
        for (const name of extra) Object.assign((selectors[name] ??= {}), patch)
        for (const name of classes) Object.assign((styles[name] ??= {}), patch)
      }
    }
  }
  for (const { selector, scale, file, line } of relativeSizes) {
    const parent = selector.split(' ')[0].slice(1)
    const base = styles[parent]?.fontSize
    if (base) Object.assign((selectors[selector] ??= {}), { fontSize: base * scale })
    else skipped.push({ file, line, reason: selector + ' font-size' })
  }
  for (const [parent, token, color] of scopedColors) {
    for (const [name, target] of colorTargets) {
      if (target === token) (selectors['.' + parent + ' .' + name] ??= {}).color = color
    }
  }
  return { styles, selectors, skipped }
}

export function styleModule(styles, dark) {
  const names = new Map(),
    unique = Object.create(null),
    aliases = []
  for (const [name, style] of Object.entries(styles)) {
    const signature = JSON.stringify(style, Object.keys(style).sort())
    if (names.has(signature)) {
      aliases.push(JSON.stringify(name) + ':styles[' + JSON.stringify(names.get(signature)) + ']')
    } else {
      names.set(signature, name)
      unique[name] = style
    }
  }
  const create = 'StyleSheet.create(' + JSON.stringify(unique) + ')'
  const output = aliases.length
    ? 'const styles=' + create + '\nexport default {...styles,' + aliases.join(',') + '}'
    : 'export default ' + create
  if (dark) {
    const changes = Object.fromEntries(
      Object.entries(dark).filter(([k, v]) => JSON.stringify(styles[k]) !== JSON.stringify(v)),
    )
    const light = aliases.length
      ? 'const styles=' + create + '\nconst light={...styles,' + aliases.join(',') + '}'
      : 'const light=' + create
    const code =
      "import {StyleSheet,Appearance} from 'react-native'\n" +
      light +
      '\nconst dark={...light,...StyleSheet.create(' +
      JSON.stringify(changes) +
      ')}' +
      "\nlet active=Appearance.getColorScheme()==='dark'?dark:light\nexport {active as default}\nexport function setTheme(mode){active=mode==='dark'?dark:light}"
    return { code, shared: aliases.length }
  }
  return { code: "import {StyleSheet} from 'react-native'\n" + output, shared: aliases.length }
}
