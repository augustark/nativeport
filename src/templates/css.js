// Shared by the converter and generated apps, so it must run in Hermes: no Node APIs, no eval.

const REM = 16
const SIDES = ['Top', 'Right', 'Bottom', 'Left']
const CORNERS = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft']
export const INHERITED =
  /^(color|font\w+|letterSpacing|lineHeight|textAlign|textTransform|textDecorationLine|numberOfLines|listStyle)$/
const FONT_KEYS = ['fontFamily', 'fontSize', 'fontStyle', 'fontWeight', 'lineHeight']
const camel = (key) => key.replace(/-([a-z])/g, (_, c) => c.toUpperCase())

// Splits on a separator outside brackets and quotes.
export function split(text, separator) {
  const parts = []
  let depth = 0,
    quote = '',
    part = ''
  for (const c of text) {
    if (quote) quote = c === quote ? '' : quote
    else if (c === '"' || c === "'") quote = c
    else if (c === '(' || c === '[') depth++
    else if (c === ')' || c === ']') depth--
    else if (!depth && (separator === ' ' ? /\s/.test(c) : c === separator)) {
      if (part.trim()) parts.push(part.trim())
      part = ''
      continue
    }
    part += c
  }
  if (part.trim()) parts.push(part.trim())
  return parts
}

/* Selectors */

const NTH = { odd: [2, 1], even: [2, 0] }
const ID = 1e6,
  CLASS = 1e3
export const IMPORTANT = 1e9

// Returns { parts: [[combinator, tests]], score }. Throws on pseudo-elements and interaction states.
export function parseSelector(source) {
  const text = source.trim()
  let at = 0,
    score = 0
  const eat = (pattern) => {
    pattern.lastIndex = at
    const match = pattern.exec(text)
    if (match) at = pattern.lastIndex
    return match
  }
  const fail = () => {
    throw Error('Unsupported selector ' + text)
  }
  function argument() {
    if (text[at] !== '(') fail()
    const start = ++at
    for (let depth = 1; depth; at++) {
      if (at >= text.length) fail()
      if (text[at] === '(') depth++
      if (text[at] === ')') depth--
    }
    return text.slice(start, at - 1).trim()
  }
  function pseudo(name) {
    if (/^(is|where|not|has)$/.test(name)) {
      const list = split(argument(), ',').map(parseSelector)
      if (name !== 'where') score += Math.max(...list.map((s) => s.score))
      return [name === 'where' ? 'is' : name, list.map((s) => s.parts)]
    }
    score += CLASS
    if (/^(root|empty|disabled|enabled|checked)$/.test(name)) return [name]
    if (/^(first|last|only)-(child|of-type)$/.test(name)) return name.split(/-(.*)/).slice(0, 2)
    const nth = /^nth-(last-)?(child|of-type)$/.exec(name)
    if (!nth) fail()
    const value = argument()
    const match = /^([+-]?\d*)n\s*(?:([+-])\s*(\d+))?$/.exec(value)
    const number = (s) => (s === '' || s === '+' ? 1 : s === '-' ? -1 : Number(s))
    const formula =
      NTH[value] ??
      (/^\d+$/.test(value)
        ? [0, Number(value)]
        : match && [number(match[1]), Number((match[2] ?? '') + (match[3] ?? 0))])
    if (!formula) fail()
    return ['nth', ...formula, Boolean(nth[1]), nth[2]]
  }
  const parts = []
  let combinator = eat(/([>+~])\s*/y)?.[1] ?? ''
  while (at < text.length) {
    const tests = []
    const type = eat(/\*|[a-zA-Z][\w-]*/y)
    if (type && type[0] !== '*') {
      tests.push(['tag', type[0].toLowerCase()])
      score++
    }
    for (;;) {
      let match
      if ((match = eat(/([.#])((?:[\w-]|[^\x00-\x7f]|\\.)+)/y))) {
        tests.push([match[1] === '.' ? 'class' : 'id', match[2].replace(/\\(.)/g, '$1')])
        score += match[1] === '.' ? CLASS : ID
      } else if (
        (match = eat(
          /\[\s*([\w-]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([\w-]+))\s*)?\]/y,
        ))
      ) {
        tests.push(['attr', match[1], match[2] ?? '', match[3] ?? match[4] ?? match[5] ?? ''])
        score += CLASS
      } else if ((match = eat(/:([\w-]+)/y))) tests.push(pseudo(match[1]))
      else break
    }
    if (!tests.length && !type) fail()
    parts.push([combinator, tests])
    const next = eat(/\s*([>+~])\s*|\s+/y)
    if (!next) break
    combinator = next[1] ?? ' '
  }
  if (at < text.length || !parts.length) fail()
  return { parts, score }
}

const elementsIn = (node) =>
  (node?.children ?? []).flat(Infinity).filter((c) => c && typeof c === 'object')
export const classesOf = (node) =>
  String(node.attrs?.className ?? node.attrs?.class ?? '')
    .split(/\s+/)
    .filter(Boolean)

export function attributeOf(node, name) {
  const attrs = node.attrs ?? {}
  if (name === 'class') return classesOf(node).join(' ')
  if (name === 'for') name = 'htmlfor'
  const key = Object.keys(attrs).find((k) => k.toLowerCase() === name)
  const value = attrs[key]
  if (value == null) return
  if (/^(aria|data)-/.test(name)) return String(value)
  return value === false ? undefined : value === true ? '' : String(value)
}

const compare = {
  '': () => true,
  '=': (a, b) => a === b,
  '~=': (a, b) => a.split(/\s+/).includes(b),
  '|=': (a, b) => a === b || a.startsWith(b + '-'),
  '^=': (a, b) => b !== '' && a.startsWith(b),
  '$=': (a, b) => b !== '' && a.endsWith(b),
  '*=': (a, b) => b !== '' && a.includes(b),
}
function peersOf(node, kind) {
  const peers = node.parentNode ? elementsIn(node.parentNode) : [node]
  return kind === 'of-type' ? peers.filter((p) => p.tag === node.tag) : peers
}
function descendants(node) {
  return elementsIn(node).flatMap((child) => [child, ...descendants(child)])
}
function passes(node, [kind, a, b, c, d]) {
  switch (kind) {
    case 'tag':
      return node.tag === a
    case 'class':
      return classesOf(node).includes(a)
    case 'id':
      return node.attrs?.id === a
    case 'attr': {
      const value = attributeOf(node, a)
      return value !== undefined && compare[b](value, c)
    }
    case 'is':
      return a.some((parts) => matches(node, parts))
    case 'not':
      return !a.some((parts) => matches(node, parts))
    case 'has':
      return a.some((parts) => {
        const beside = parts[0][0] === '+' || parts[0][0] === '~'
        const pool = beside
          ? peersOf(node).flatMap((p) => [p, ...descendants(p)])
          : descendants(node)
        return pool.some((other) => matches(other, parts, node))
      })
    case 'first':
      return peersOf(node, a)[0] === node
    case 'last':
      return peersOf(node, a).at(-1) === node
    case 'only':
      return peersOf(node, a).length === 1
    case 'nth': {
      const peers = peersOf(node, d)
      const place = c ? peers.length - peers.indexOf(node) : peers.indexOf(node) + 1
      return a ? (place - b) / a >= 0 && (place - b) % a === 0 : place === b
    }
    case 'empty':
      return !(node.children ?? []).some((child) => child != null && child !== '')
    case 'disabled':
      return Boolean(node.attrs?.disabled)
    case 'enabled':
      return !node.attrs?.disabled
    case 'checked':
      return Boolean(node.attrs?.checked ?? node.attrs?.selected)
    case 'root':
      return node.tag === 'html'
  }
  return false
}
// The page shell is not part of a converted tree, so html, body and :root count as present above it.
const isPage = ([, tests]) =>
  tests.length > 0 && tests.every(([k, v]) => k === 'root' || (k === 'tag' && /^(html|body)$/.test(v)))

export function matches(node, parts, scope) {
  function related(n, combinator, accept) {
    if (combinator === '+' || combinator === '~') {
      const peers = peersOf(n)
      const before = peers.slice(0, peers.indexOf(n))
      return combinator === '+' ? before.length > 0 && accept(before.at(-1)) : before.some(accept)
    }
    for (let p = n.parentNode; p; p = p.parentNode) {
      if (accept(p)) return true
      if (combinator === '>') return false
    }
    return false
  }
  function step(n, i) {
    if (!parts[i][1].every((test) => passes(n, test))) return false
    const combinator = parts[i][0]
    if (i === 0) return scope ? related(n, combinator || ' ', (p) => p === scope) : !combinator
    if (/^[ >]$/.test(combinator) && parts.slice(0, i).every(isPage))
      return combinator === ' ' || !n.parentNode
    return related(n, combinator, (p) => step(p, i - 1))
  }
  return step(node, parts.length - 1)
}

/* Values */

// Evaluates calc(), min(), max() and clamp() when every term is absolute.
function calculate(source) {
  const text = source
    .replace(/env\([^(),]*(?:,\s*([^()]*))?\)/g, (_, fallback) => fallback || '0px')
    .replace(/((?:\d*\.)?\d+)(px|rem)\b/g, (_, n, unit) => String(n * (unit === 'rem' ? REM : 1)))
  const tokens = text.match(/(?:\d*\.)?\d+|calc|min|max|clamp|[-+*/(),]/g) ?? []
  if (tokens.join('') !== text.replace(/\s+/g, '')) return
  let at = 0
  function list() {
    at++
    const values = [sum()]
    while (tokens[at] === ',') {
      at++
      values.push(sum())
    }
    if (tokens[at++] !== ')') return [NaN]
    return values
  }
  function term() {
    const token = tokens[at]
    if (token === '-') {
      at++
      return -term()
    }
    if (token === '(') return list()[0]
    if (/^[a-z]/.test(token ?? '')) {
      at++
      const values = list()
      if (token === 'min') return Math.min(...values)
      if (token === 'max') return Math.max(...values)
      if (token === 'clamp') return Math.max(values[0], Math.min(values[1], values[2]))
      return values[0]
    }
    at++
    return Number(token)
  }
  function product() {
    let value = term()
    while (tokens[at] === '*' || tokens[at] === '/')
      value = tokens[at++] === '*' ? value * term() : value / term()
    return value
  }
  function sum() {
    let value = product()
    while (tokens[at] === '+' || tokens[at] === '-')
      value = tokens[at++] === '+' ? value + product() : value - product()
    return value
  }
  const value = sum()
  return at === tokens.length && Number.isFinite(value) ? value : undefined
}

// em and viewport units stay as strings: only the runtime knows the font size and window.
export function length(value) {
  const match = /^([+-]?(?:\d*\.)?\d+)(px|rem|em|%|[sdl]?v[wh])?$/.exec(value)
  if (!match) return /^(calc|min|max|clamp|env)\(/.test(value) ? calculate(value) : undefined
  const n = Number(match[1])
  const unit = match[2]
  if (!unit) return n === 0 ? 0 : undefined
  if (unit === 'px') return n
  if (unit === 'rem') return n * REM
  return n === 0 ? 0 : n + unit.replace(/^[sdl](?=v)/, '')
}

const NOT_COLORS =
  /^(auto|none|inherit|initial|unset|revert|normal|solid|dashed|dotted|canvas|canvastext)$/i
function color(v) {
  if (/^currentcolor$/i.test(v)) return 'currentColor'
  if (/^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(v)) return v
  if (/^(rgb|hsl)a?\([^()]+\)$/i.test(v)) return v
  if (/^[a-z]+$/i.test(v) && !NOT_COLORS.test(v)) return v
  // Kept for the runtime when a class redefines the token.
  if (/^var\(--[\w-]+, [^()]+(\([^()]*\))?\)$/.test(v)) return v
}
const family = (v) => {
  const name = split(v, ',')[0]?.replace(/["']/g, '')
  return /^(system-ui|sans-serif|-apple-system|BlinkMacSystemFont|ui-sans-serif)$/.test(name)
    ? 'System'
    : name
}
const weight = (v) =>
  /^\d+$/.test(v)
    ? String(Math.min(900, Math.max(100, Math.round(v / 100) * 100)))
    : { normal: '400', bold: '700', bolder: '700', lighter: '300' }[v]
const lineHeight = (v) => (/^[\d.]+$/.test(v) ? v + 'em' : length(v))
function font(v) {
  const match = /^(.*?)(\S*\d(?:px|rem|em|%))(?:\s*\/\s*(\S+))?\s+(.+)$/.exec(v)
  const size = match && length(match[2])
  if (!size) return
  const words = split(match[1], ' ')
  return {
    fontStyle: words.includes('italic') ? 'italic' : 'normal',
    fontWeight: words.map(weight).find(Boolean) ?? '400',
    fontSize: size,
    lineHeight: match[3] && lineHeight(match[3]),
    fontFamily: family(match[4]),
  }
}

function track(v) {
  const range = /^minmax\((.+),\s*(.+)\)$/.exec(v)
  if (range) return track(range[2])
  if (/^[\d.]+fr$/.test(v)) return { fr: parseFloat(v) }
  if (/^(auto|min-content|max-content)$/.test(v)) return 'auto'
  return length(v)
}
function tracks(v) {
  if (v === 'none') return { grid: null }
  const fit = /^repeat\(auto-fi[tl]l?,\s*minmax\((.+),\s*1fr\)\)$/.exec(v)
  if (fit) {
    const fitted = length(/^min\(/.test(fit[1]) ? split(fit[1].slice(4, -1), ',')[0] : fit[1])
    return fitted === undefined ? undefined : { grid: { fit: fitted } }
  }
  const list = split(v, ' ').flatMap((item) => {
    const repeat = /^repeat\((\d+),\s*(.+)\)$/.exec(item)
    if (!repeat) return [track(item)]
    if (Number(repeat[1]) > 256) return [undefined]
    return Array.from({ length: Number(repeat[1]) }, () => split(repeat[2], ' ').map(track)).flat()
  })
  return list.includes(undefined) ? undefined : { grid: list }
}
function span(v) {
  if (/^1\s*\/\s*-1$/.test(v)) return { span: 'all' }
  const match = /^span (\d+)$/.exec(v)
  return match ? { span: Number(match[1]) } : undefined
}

const DISPLAY = {
  block: ['block'],
  'list-item': ['block'],
  'flow-root': ['block'],
  contents: ['block'],
  '-webkit-box': ['block'],
  flex: ['flex'],
  grid: ['grid'],
  inline: [null, true],
  'inline-block': ['block', true],
  'inline-flex': ['flex', true],
  'inline-grid': ['grid', true],
}
const ALIGN = { start: 'flex-start', end: 'flex-end', left: 'flex-start', right: 'flex-end', normal: 'stretch' }
const ALIGNMENTS =
  /^(center|stretch|flex-start|flex-end|baseline|space-between|space-around|space-evenly)$/
const align = (v) => {
  const value = ALIGN[v] ?? v
  return ALIGNMENTS.test(value) ? value : undefined
}
const pair = (first, second) => (v) => {
  const [a, b = a] = split(v, ' ').map(align)
  return { [first]: a, [second]: b }
}
const KEYWORDS = {
  flexDirection: /^(row|column)(-reverse)?$/,
  flexWrap: /^(no)?wrap(-reverse)?$/,
  fontStyle: /^(normal|italic)$/,
  textTransform: /^(none|uppercase|lowercase|capitalize)$/,
  pointerEvents: /^(none|auto)$/,
  objectFit: /^(cover|contain|fill|none|scale-down)$/,
  borderStyle: /^(solid|dashed|dotted)$/,
  strokeLinejoin: /./,
  strokeLinecap: /./,
  strokeDasharray: /^[^()]+$/,
  fillRule: /./,
}
const LENGTHS =
  /^((min|max)?(Width|Height)|width|height|fontSize|top|bottom|left|right|rowGap|columnGap|flexBasis|(margin|padding)(Top|Right|Bottom|Left)|border((Top|Right|Bottom|Left)?Width|(Top|Bottom)(Left|Right)Radius))$/
const AUTO = /^(width|height|flexBasis|margin\w+)$/

const prefixed = (prefix, side, suffix = '') =>
  prefix === 'inset' ? side.toLowerCase() : prefix + side + suffix
function box(prefix, v, convert, suffix, sides = SIDES) {
  const values = split(v, ' ').map(convert)
  if (!values.length || values.length > 4 || values.includes(undefined)) return
  const [a, b = a, c = a, d = b] = values
  return Object.fromEntries(sides.map((side, i) => [prefixed(prefix, side, suffix), [a, b, c, d][i]]))
}
const spacing = (v) => (v === 'auto' ? v : length(v))
function border(name, v) {
  if (/^(0|none|0px)$/.test(v)) return { [name + 'Width']: 0 }
  const patch = { [name + 'Width']: 3, [name + 'Color']: 'currentColor' }
  let isDrawn = false
  for (const word of split(v, ' ')) {
    if (/^(solid|dashed|dotted)$/.test(word)) {
      isDrawn = true
      if (word !== 'solid' || name === 'border') patch.borderStyle = word
    } else if (length(word) !== undefined) patch[name + 'Width'] = length(word)
    else if (color(word)) patch[name + 'Color'] = color(word)
    else return
  }
  return isDrawn ? patch : undefined
}
const absolute = (v) => v.replace(/(-?(?:\d*\.)?\d+)rem\b/g, (_, n) => n * REM + 'px')

const PROPERTIES = {
  display: (v) =>
    v === 'none'
      ? { display: 'none' }
      : DISPLAY[v] && { display: 'flex', layout: DISPLAY[v][0], isInline: Boolean(DISPLAY[v][1]) },
  position: (v) => {
    const position = { fixed: 'absolute', sticky: 'relative' }[v] ?? v
    return /^(absolute|relative|static)$/.test(position) ? { position } : undefined
  },
  flex(v) {
    if (v === 'none') v = '0 0 auto'
    if (v === 'auto') v = '1 1 auto'
    if (/^[\d.]+$/.test(v)) return { flex: Number(v) }
    const [grow, shrink, basis] = split(v, ' ')
    const flexBasis = basis === 'auto' ? basis : length(basis ?? '')
    if (!(grow >= 0) || !(shrink >= 0) || flexBasis === undefined) return
    return { flexGrow: Number(grow), flexShrink: Number(shrink), flexBasis }
  },
  gridTemplateColumns: tracks,
  gridColumn: span,
  gridAutoFlow: (v) => (/^(row|column)$/.test(v) ? { gridFlow: v } : undefined),
  gap: (v) => {
    const [rowGap, columnGap = rowGap] = split(v, ' ').map(length)
    return { rowGap, columnGap }
  },
  alignItems: (v) => ({ alignItems: align(v) }),
  alignSelf: (v) => ({ alignSelf: v === 'auto' ? v : align(v) }),
  alignContent: (v) => ({ alignContent: align(v) }),
  justifyContent: (v) => ({ justifyContent: v === 'normal' ? 'flex-start' : align(v) }),
  justifyItems: (v) => ({ justifyItems: align(v) }),
  justifySelf: (v) => ({ alignSelf: align(v) }),
  placeItems: pair('alignItems', 'justifyItems'),
  placeContent: pair('alignContent', 'justifyContent'),
  margin: (v) => box('margin', v, spacing),
  padding: (v) => box('padding', v, length),
  inset: (v) => box('inset', v, spacing),
  borderWidth: (v) => box('border', v, length, 'Width'),
  borderColor: (v) =>
    split(v, ' ').length === 1 ? { borderColor: color(v) } : box('border', v, color, 'Color'),
  borderRadius: (v) =>
    split(v, ' ').length === 1
      ? { borderRadius: length(v) }
      : box('border', v, length, 'Radius', CORNERS),
  background(v) {
    if (v === 'none') return { backgroundColor: 'transparent' }
    const found = split(v, ' ').map(color).find(Boolean)
    return found && !/gradient\(/.test(v) ? { backgroundColor: found } : undefined
  },
  boxShadow: (v) => (/var\(|color-mix\(|calc\(/.test(v) ? undefined : { boxShadow: absolute(v) }),
  font,
  fontFamily: (v) => ({ fontFamily: family(v) }),
  fontWeight: (v) => ({ fontWeight: weight(v) }),
  fontVariantNumeric: (v) => ({ fontVariant: v === 'normal' ? [] : split(v, ' ') }),
  lineHeight: (v) => ({ lineHeight: lineHeight(v) }),
  letterSpacing: (v) => ({ letterSpacing: v === 'normal' ? 0 : length(v) }),
  textAlign: (v) => {
    const textAlign = { start: 'left', end: 'right' }[v] ?? v
    return /^(left|right|center|justify)$/.test(textAlign) ? { textAlign } : undefined
  },
  textDecoration: (v) => ({
    textDecorationLine: split(v, ' ').find((w) => /^(none|underline|line-through)$/.test(w)),
  }),
  whiteSpace: (v) =>
    v === 'nowrap' ? { numberOfLines: 1 } : /^(normal|pre-line|pre-wrap)$/.test(v) ? { numberOfLines: 0 } : undefined,
  WebkitLineClamp: (v) => (/^\d+$/.test(v) ? { numberOfLines: Number(v) } : undefined),
  overflow: (v) => {
    const overflow = v === 'clip' ? 'hidden' : v === 'auto' ? 'scroll' : v
    return /^(hidden|visible|scroll)$/.test(overflow) ? { overflow, scroll: overflow === 'scroll' ? 'y' : null } : undefined
  },
  overflowX: (v) => (/^(auto|scroll)$/.test(v) ? { scroll: 'x' } : undefined),
  overflowY: (v) => PROPERTIES.overflow(v),
  aspectRatio: (v) => {
    const match = /^([\d.]+)(?:\s*\/\s*([\d.]+))?$/.exec(v)
    return match ? { aspectRatio: match[1] / (match[2] ?? 1) } : undefined
  },
  visibility: (v) => (v === 'hidden' ? { opacity: 0, pointerEvents: 'none' } : undefined),
  opacity: (v) =>
    /^[\d.]+%?$/.test(v) ? { opacity: parseFloat(v) / (v.endsWith('%') ? 100 : 1) } : undefined,
  translate: (v) => {
    const [x, y = 0] = split(v, ' ').map(length)
    return x === undefined || y === undefined
      ? undefined
      : { translate: [{ translateX: x }, { translateY: y }] }
  },
  scale: (v) => (v === 'none' ? { scale: null } : /^[\d.]+$/.test(v) ? { scale: [{ scale: Number(v) }] } : undefined),
  rotate: (v) => (/^-?[\d.]+(deg|rad)$/.test(v) ? { rotate: [{ rotate: v }] } : undefined),
  transform: (v) =>
    v === 'none' ? { transform: null } : /var\(|calc\(/.test(v) ? undefined : { transform: absolute(v) },
  listStyle: (v) => ({ listStyle: /\bnone\b/.test(v) ? 'none' : /decimal/.test(v) ? 'decimal' : 'disc' }),
  fill: (v) => (v === 'none' ? { fill: v } : { fill: color(v) }),
  stroke: (v) => (v === 'none' ? { stroke: v } : { stroke: color(v) }),
  strokeWidth: (v) => ({ strokeWidth: /^[\d.]+$/.test(v) ? Number(v) : length(v) }),
  color: (v) => ({ color: color(v) }),
  backgroundColor: (v) => ({ backgroundColor: color(v) }),
}
PROPERTIES.textDecorationLine = PROPERTIES.textDecoration
PROPERTIES.listStyleType = PROPERTIES.listStyle
for (const side of SIDES) {
  PROPERTIES['border' + side] = (v) => border('border' + side, v)
  PROPERTIES[`border${side}Color`] = (v) => ({ [`border${side}Color`]: color(v) })
}
PROPERTIES.border = (v) => border('border', v)
for (const [axis, start, end] of [
  ['Block', 'Top', 'Bottom'],
  ['Inline', 'Left', 'Right'],
])
  for (const prefix of ['margin', 'padding', 'inset']) {
    PROPERTIES[prefix + axis] = (v) => box(prefix, v, spacing, '', [start, end])
    PROPERTIES[prefix + axis + 'Start'] = (v) => ({ [prefixed(prefix, start)]: spacing(v) })
    PROPERTIES[prefix + axis + 'End'] = (v) => ({ [prefixed(prefix, end)]: spacing(v) })
  }
PROPERTIES.borderBlock = (v) => {
  const [top, bottom] = ['borderTop', 'borderBottom'].map((name) => border(name, v))
  return top && { ...top, ...bottom }
}

// No meaning on a touch screen, or already the native behavior.
export const NOT_APPLICABLE =
  /^(cursor|touch-action|user-select|-webkit-(user-select|tap-highlight-color|touch-callout|box-orient|appearance|font-smoothing)|-moz-osx-font-smoothing|resize|appearance|outline(-.+)?|scrollbar-.+|overscroll-behavior(-.+)?|will-change|overflow-wrap|word-break|hyphens|text-overflow|text-wrap|isolation|box-sizing|color-scheme|text-size-adjust|-webkit-text-size-adjust|caret-color|accent-color|scroll-(margin|padding|behavior).*|text-underline-offset|text-decoration-(color|thickness)|font-display|border-collapse|border-spacing|table-layout|field-sizing|text-rendering)$/

// Returns the native patch for one declaration, or undefined when it cannot be represented.
export function declare(property, source) {
  const value = source.trim()
  if (property.startsWith('--')) return { [property]: value }
  const key = camel(property)
  if (value === 'inherit') {
    if (key === 'font') return Object.fromEntries(FONT_KEYS.map((k) => [k, 'inherit']))
    return INHERITED.test(key) ? { [key]: 'inherit' } : undefined
  }
  let patch
  if (Object.hasOwn(PROPERTIES, key)) patch = PROPERTIES[key](value)
  else if (KEYWORDS[key]) patch = KEYWORDS[key].test(value) ? { [key]: value } : undefined
  else if (/^(flexGrow|flexShrink|zIndex)$/.test(key))
    patch = /^-?[\d.]+$/.test(value) ? { [key]: Number(value) } : undefined
  else if (LENGTHS.test(key))
    patch = { [key]: value === 'auto' && AUTO.test(key) ? value : length(value) }
  if (!patch) return
  const isComplete = Object.entries(patch).every(([k, v]) => v !== undefined || k === 'lineHeight')
  return isComplete ? Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) : undefined
}

export function inlineStyle(text) {
  return Object.assign(
    {},
    ...split(text, ';').map((line) => {
      const at = line.indexOf(':')
      return declare(line.slice(0, at).trim(), line.slice(at + 1))
    }),
  )
}
