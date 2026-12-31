import postcss from 'postcss'
import { tokensFor, isRoot } from './tokens.js'
import { declare, length, parseSelector, split, IMPORTANT, NOT_APPLICABLE } from './templates/dom/css.js'

const BELOW = 0.02

// Returns width and height limits, { never } for the other theme, { ignored } for non-touch rules, or null.
function mediaLimits(query, dark) {
  if (/^print$|hover|pointer|prefers-reduced-motion/.test(query)) return { ignored: true }
  const limits = {}
  const tighten = (key, value) => {
    const pick = key.startsWith('min') ? Math.max : Math.min
    limits[key] = limits[key] === undefined ? value : pick(limits[key], value)
  }
  for (const part of query.toLowerCase().split(/\s+and\s+/)) {
    if (/^(only )?(screen|all)$/.test(part)) continue
    const scheme = /^\(prefers-color-scheme:\s*(dark|light)\)$/.exec(part)
    if (scheme) {
      if ((scheme[1] === 'dark') !== dark) limits.never = true
      continue
    }
    const classic = /^\((min|max)-(width|height):\s*(.+)\)$/.exec(part)
    const range = /^\((width|height)\s*(<=?|>=?)\s*(.+)\)$/.exec(part)
    const limit = length(classic?.[3] ?? range?.[3] ?? '')
    // In a media query, em means the browser's default font size.
    const size = /\dem$/.test(limit) ? parseFloat(limit) * 16 : limit
    if (typeof size !== 'number') return null
    if (classic) tighten(classic[1] + (classic[2] === 'width' ? 'Width' : 'Height'), size)
    else {
      const side = range[1] === 'width' ? 'Width' : 'Height'
      if (range[2].startsWith('<')) tighten('max' + side, range[2] === '<' ? size - BELOW : size)
      else tighten('min' + side, range[2] === '>' ? size + BELOW : size)
    }
  }
  return limits
}

function nestedSelectors(selectors, parents) {
  if (!parents) return selectors
  const parent = ':is(' + parents.join(',') + ')'
  return selectors.map((s) => (s.includes('&') ? s.replaceAll('&', parent) : parent + ' ' + s))
}

// Rules keep selector, specificity and source order so generated apps can run the real cascade.
export function stylesheets(sources, dark = false) {
  const roots = Object.entries(sources).map(([file, code]) => [file, postcss.parse(code)])
  const { resolve, scoped } = tokensFor(
    roots.map(([, root]) => root),
    dark,
  )
  const rules = [],
    skipped = [],
    notApplicable = [],
    fonts = []

  function declarations(nodes, skip, ignore) {
    const normal = {},
      important = {}
    for (const node of nodes) {
      if (node.type !== 'decl') continue
      if (NOT_APPLICABLE.test(node.prop)) {
        ignore(node, node.toString())
        continue
      }
      const token = /^var\(\s*(--[\w-]+)\s*\)$/.exec(node.value)?.[1]
      const resolved = resolve(node.value)
      const patch =
        (scoped.has(token) && declare(node.prop, `var(${token}, ${resolved})`)) ||
        declare(node.prop, resolved)
      if (patch) Object.assign(node.important ? important : normal, patch)
      else skip(node, node.toString())
    }
    return { normal, important }
  }

  function visit(file, nodes, limits, parents) {
    const note = (list) => (node, reason) =>
      list.push({ file, line: node.source.start.line, reason })
    const skip = note(skipped),
      ignore = note(notApplicable)
    for (const node of nodes) {
      if (node.type === 'atrule') {
        if (node.name === 'font-face') {
          const value = (prop) => node.nodes.find((d) => d.prop === prop)?.value ?? ''
          const urls = [...value('src').matchAll(/url\(["']?([^"')]+)["']?\)/g)].map((m) => m[1])
          fonts.push({
            file,
            line: node.source.start.line,
            family: value('font-family').replace(/["']/g, ''),
            urls,
          })
        } else if (node.name === 'layer' && node.nodes) visit(file, node.nodes, limits, parents)
        else if (node.name === 'media') {
          const added = split(node.params, ',').length === 1 && mediaLimits(node.params, dark)
          if (!added) skip(node, '@media ' + node.params)
          else if (added.ignored) ignore(node, '@media ' + node.params)
          else visit(file, node.nodes, { ...limits, ...added }, parents)
        } else skip(node, '@' + node.name + ' ' + node.params)
        continue
      }
      if (node.type !== 'rule') continue
      if (isRoot(node.selector) && node.nodes.every((d) => d.type !== 'decl' || d.prop.startsWith('--') || NOT_APPLICABLE.test(d.prop))) {
        if (limits.minWidth ?? limits.maxWidth) skip(node, 'design tokens inside a width query')
        continue
      }
      const selectors = nestedSelectors(node.selectors, parents)
      const parsed = selectors.flatMap((selector) => {
        try {
          return [parseSelector(selector)]
        } catch {
          skip(node, selector)
          return []
        }
      })
      if (parsed.length) {
        const { normal, important } = declarations(node.nodes, skip, ignore)
        for (const [style, extra] of [
          [normal, 0],
          [important, IMPORTANT],
        ])
          if (Object.keys(style).length)
            for (const { parts, score } of parsed)
              rules.push({ parts, score: score + extra, style, limits })
      }
      const inner = node.nodes.filter((d) => d.type === 'rule' || d.type === 'atrule')
      if (inner.length) visit(file, inner, limits, selectors)
    }
  }
  for (const [file, root] of roots) visit(file, root.nodes, {})
  return { rules, skipped, notApplicable, fonts, styles: plainStyles(rules) }
}

// Plain class and tag styles for handwritten screens that import styles.js directly.
function plainStyles(rules) {
  const styles = Object.create(null)
  for (const { parts, style, limits } of rules) {
    const [[, tests]] = parts
    if (parts.length > 1 || tests.length !== 1 || Object.keys(limits).length) continue
    const [kind, name] = tests[0]
    if (kind !== 'class' && kind !== 'tag') continue
    Object.assign((styles[kind === 'class' ? name : '$' + name] ??= {}), style)
  }
  for (const [name, style] of Object.entries(styles)) styles[name] = plain(style)
  return styles
}
const INTERNAL = /^(--.*|grid|gridFlow|span|layout|isInline|justifyItems|scroll|translate|scale|rotate|listStyle|numberOfLines)$/
function plain(style) {
  const size = typeof style.fontSize === 'number' ? style.fontSize : 16
  const entries = Object.entries(style).flatMap(([key, value]) => {
    if (INTERNAL.test(key) || value === 'inherit' || value === 'currentColor') return []
    if (/v[wh]$/.test(value)) return []
    if (/^-?[\d.]+em$/.test(value)) return [[key, parseFloat(value) * size]]
    const fallback = /^var\(--[\w-]+, (.+)\)$/.exec(value)
    return [[key, fallback ? fallback[1] : value]]
  })
  const result = Object.fromEntries(entries)
  if (style.layout) result.flexDirection ??= style.layout === 'flex' ? 'row' : 'column'
  return result
}

const isEqual = (a, b) => JSON.stringify(a) === JSON.stringify(b)

export function styleModule(light, dark = light) {
  const changes = Object.fromEntries(
    Object.entries(dark.styles).filter(([name, style]) => !isEqual(style, light.styles[name])),
  )
  const isActive = (rule) => !rule.limits.never
  const limitsOf = ({ never, ...sizes }) => (Object.keys(sizes).length ? sizes : 0)
  const themed = (style, rule) => (isActive(rule) ? style : {})
  const rows = light.rules.map((rule, i) => {
    const day = themed(rule.style, rule),
      night = themed(dark.rules[i].style, dark.rules[i])
    return [rule.parts, rule.score, day, isEqual(day, night) ? 0 : night, limitsOf(rule.limits)]
  })
  return `import { StyleSheet, Appearance } from 'react-native'
const light = StyleSheet.create(${JSON.stringify(light.styles)})
const dark = { ...light, ...StyleSheet.create(${JSON.stringify(changes)}) }
let chosen
export const isDark = () => (chosen ?? Appearance.getColorScheme()) === 'dark'
let active = isDark() ? dark : light
export { active as default }
export function setTheme(mode) { chosen = mode; active = isDark() ? dark : light }
// [selector, specificity, light style, dark style when different, size limits]
export const rules = ${JSON.stringify(rows)}
`
}
