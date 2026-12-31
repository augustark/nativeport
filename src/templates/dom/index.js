import React from 'react'
import {
  View,
  Text,
  Pressable,
  TextInput,
  Modal,
  Switch,
  Image,
  ScrollView,
  Linking,
  Dimensions,
  useWindowDimensions,
  useColorScheme,
} from 'react-native'
import { rules, isDark } from './styles.js'
import { INHERITED, attributeOf, classesOf, declare, inlineStyle, matches, parseSelector, split } from './css.js'

export const Navigation = React.createContext(null)
// svg.js registers itself here, so apps without SVG do not need react-native-svg.
export const renderers = {}

/* Elements: the part of the DOM that converted code uses */

const PROPERTIES = [
  'className', 'id', 'value', 'checked', 'disabled', 'hidden', 'open', 'href', 'src', 'alt', 'type',
  'name', 'placeholder', 'title', 'selected', 'readOnly', 'required', 'maxLength', 'tabIndex', 'min', 'max',
]
const isNode = (value) => value instanceof Node
const selectorCache = new Map()
function selectorsFor(text) {
  if (!selectorCache.has(text)) selectorCache.set(text, split(text, ',').map((s) => parseSelector(s).parts))
  return selectorCache.get(text)
}
const dataKey = (key) => 'data-' + key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())
const kebab = (key) => key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())

class Node {
  constructor(tag, attrs, children) {
    this.tag = tag
    this.attrs = { ...attrs }
    this.children = []
    this.parentNode = null
    this.listeners = {}
    this.styleChanges = {}
    this.append(...children)
  }
  changed() {
    let root = this
    while (root.parentNode) root = root.parentNode
    root.update?.()
  }
  insert(index, items) {
    const added = items.flat(Infinity)
    const next = this.children[index]
    for (const child of added) if (isNode(child)) child.detach()
    const at = next === undefined ? this.children.length : Math.max(0, this.children.indexOf(next))
    this.children.splice(at, 0, ...added)
    for (const child of added) if (isNode(child)) child.parentNode = this
    this.changed()
  }
  detach() {
    const parent = this.parentNode
    if (!parent) return
    parent.children = parent.children.filter((c) => c !== this)
    this.parentNode = null
  }
  append(...items) {
    this.insert(this.children.length, items)
  }
  appendChild(item) {
    this.append(item)
    return item
  }
  prepend(...items) {
    this.insert(0, items)
  }
  insertBefore(item, next) {
    this.insert(next ? this.children.indexOf(next) : this.children.length, [item])
    return item
  }
  before(...items) {
    this.parentNode?.insert(this.parentNode.children.indexOf(this), items)
  }
  after(...items) {
    this.parentNode?.insert(this.parentNode.children.indexOf(this) + 1, items)
  }
  replaceChildren(...items) {
    for (const child of this.children) if (isNode(child)) child.parentNode = null
    this.children = []
    this.append(...items)
  }
  replaceWith(...items) {
    this.before(...items)
    this.remove()
  }
  remove() {
    const parent = this.parentNode
    this.detach()
    parent?.changed()
  }
  removeChild(child) {
    child.remove()
    return child
  }
  get parentElement() {
    return this.parentNode
  }
  get tagName() {
    return this.tag.toUpperCase()
  }
  get childNodes() {
    return this.children
  }
  get firstChild() {
    return this.children[0] ?? null
  }
  get firstElementChild() {
    return this.children.find(isNode) ?? null
  }
  get nextElementSibling() {
    const peers = this.parentNode?.children.filter(isNode) ?? []
    return peers[peers.indexOf(this) + 1] ?? null
  }
  get previousElementSibling() {
    const peers = this.parentNode?.children.filter(isNode) ?? []
    return peers[peers.indexOf(this) - 1] ?? null
  }
  get textContent() {
    return this.children.map((c) => (isNode(c) ? c.textContent : typeof c === 'object' ? '' : c)).join('')
  }
  set textContent(value) {
    this.replaceChildren(...(value == null || value === '' ? [] : [String(value)]))
  }
  getAttribute(name) {
    return attributeOf(this, name.toLowerCase()) ?? null
  }
  hasAttribute(name) {
    return this.getAttribute(name) !== null
  }
  setAttribute(name, value) {
    const key =
      Object.keys(this.attrs).find((k) => k.toLowerCase() === name.toLowerCase()) ??
      (name === 'class' ? 'className' : name)
    this.attrs[key] = value === '' ? true : value
    this.changed()
  }
  removeAttribute(name) {
    for (const key of Object.keys(this.attrs))
      if (key.toLowerCase() === name.toLowerCase() || (name === 'class' && key === 'className'))
        delete this.attrs[key]
    this.changed()
  }
  toggleAttribute(name, force = !this.hasAttribute(name)) {
    if (force) this.setAttribute(name, '')
    else this.removeAttribute(name)
    return force
  }
  get classList() {
    const node = this
    const write = (names) => {
      node.className = [...new Set(names)].join(' ')
    }
    return {
      contains: (name) => classesOf(node).includes(name),
      add: (...names) => write([...classesOf(node), ...names]),
      remove: (...names) => write(classesOf(node).filter((c) => !names.includes(c))),
      toggle(name, force = !classesOf(node).includes(name)) {
        write(force ? [...classesOf(node), name] : classesOf(node).filter((c) => c !== name))
        return force
      },
    }
  }
  get dataset() {
    return new Proxy(this, {
      get: (node, key) => node.getAttribute(dataKey(key)) ?? undefined,
      has: (node, key) => node.hasAttribute(dataKey(key)),
      set(node, key, value) {
        node.setAttribute(dataKey(key), String(value))
        return true
      },
      deleteProperty(node, key) {
        node.removeAttribute(dataKey(key))
        return true
      },
    })
  }
  get style() {
    const change = (node, property, value) => {
      node.styleChanges[property] = String(value ?? '')
      node.changed()
      return true
    }
    return new Proxy(this, {
      get(node, key) {
        if (key === 'setProperty') return (property, value) => change(node, property, value)
        if (key === 'removeProperty') return (property) => change(node, property, '')
        return node.styleChanges[kebab(key)] ?? ''
      },
      set: (node, key, value) => change(node, kebab(key), value),
    })
  }
  matches(selector) {
    return selectorsFor(selector).some((parts) => matches(this, parts))
  }
  closest(selector) {
    for (let node = this; node; node = node.parentNode) if (node.matches(selector)) return node
    return null
  }
  contains(other) {
    for (let node = other; node; node = node?.parentNode) if (node === this) return true
    return false
  }
  querySelectorAll(selector) {
    return this.children
      .filter(isNode)
      .flatMap((c) => [...(c.matches(selector) ? [c] : []), ...c.querySelectorAll(selector)])
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null
  }
  addEventListener(type, handler, options) {
    const list = (this.listeners[type] ??= [])
    if (!list.some((l) => l.handler === handler)) list.push({ handler, once: Boolean(options?.once) })
  }
  removeEventListener(type, handler) {
    this.listeners[type] = (this.listeners[type] ?? []).filter((l) => l.handler !== handler)
  }
  dispatchEvent(event) {
    return emit(this, event.type, event)
  }
  click() {
    press(this)
  }
  focus() {
    this.native?.focus?.()
  }
  blur() {
    this.native?.blur?.()
  }
  select() {}
  scrollIntoView() {}
  showModal() {
    this.open = true
  }
  show() {
    this.open = true
  }
  close(returnValue) {
    if (!this.open) return
    if (returnValue !== undefined) this.returnValue = returnValue
    this.open = false
    emit(this, 'close')
  }
  requestSubmit() {
    submit(this)
  }
  reset() {
    for (const field of this.querySelectorAll('input, textarea, select')) field.value = ''
    emit(this, 'reset')
  }
  get options() {
    return this.querySelectorAll('option')
  }
}
for (const key of PROPERTIES)
  Object.defineProperty(Node.prototype, key, {
    get() {
      const value = this.attrs[key]
      if (key === 'value') return readValue(this)
      if (value !== undefined) return value
      return /^(checked|disabled|hidden|open|selected|readOnly|required)$/.test(key) ? false : ''
    },
    set(value) {
      this.attrs[key] = value
      this.changed()
    },
  })
for (const type of ['click', 'input', 'change', 'submit', 'close', 'toggle', 'focus', 'blur'])
  Object.defineProperty(Node.prototype, 'on' + type, {
    get() {
      return this.attrs['on' + type] ?? null
    },
    set(handler) {
      this.attrs['on' + type] = handler
    },
  })

function readValue(node) {
  const { value } = node.attrs
  if (node.tag === 'option') return String(value ?? node.textContent)
  if (node.tag === 'select')
    return String(value ?? (node.options.find((o) => o.selected) ?? node.options[0])?.value ?? '')
  if (value == null && /^(checkbox|radio)$/.test(node.attrs.type)) return 'on'
  if (value == null && node.tag === 'textarea') return node.textContent
  return node.tag === 'li' || value == null ? (value ?? '') : String(value)
}

export const element = (tag, attrs, ...children) => new Node(tag, attrs, children)

/* Events */

const BUBBLES = /^(click|input|change|submit|reset|keydown)$/
function handlersOf(node, type) {
  const names = [
    'on' + type,
    'on' + type[0].toUpperCase() + type.slice(1),
    ...(type === 'input' ? ['onChange'] : []),
  ]
  const own = names.filter((n) => !(type === 'change' && n === 'onChange')).map((n) => node.attrs[n])
  return [...new Set(own.filter((h) => typeof h === 'function'))]
}
function emit(target, type, details = {}) {
  const event = {
    ...details,
    type,
    target,
    defaultPrevented: false,
    isStopped: false,
    preventDefault() {
      event.defaultPrevented = true
    },
    stopPropagation() {
      event.isStopped = true
    },
    stopImmediatePropagation() {
      event.isStopped = true
    },
  }
  for (let node = target; node; node = node.parentNode) {
    event.currentTarget = node
    for (const handler of handlersOf(node, type)) handler.call(node, event)
    for (const listener of [...(node.listeners[type] ?? [])]) {
      if (listener.once) node.removeEventListener(type, listener.handler)
      if (typeof listener.handler === 'function') listener.handler.call(node, event)
      else listener.handler.handleEvent(event)
    }
    if (event.isStopped || !BUBBLES.test(type)) break
  }
  return !event.defaultPrevented
}
function submit(form) {
  if (emit(form, 'submit') && form.attrs.method === 'dialog') form.closest('dialog')?.close()
}
function press(node, navigate) {
  if (node.disabled || !emit(node, 'click')) return
  const form = node.tag === 'button' && /^(|submit)$/.test(node.type) && node.closest('form')
  if (form) submit(form)
  const { href } = node.attrs
  if (node.tag !== 'a' || !href) return
  if (navigate) navigate(href)
  else if (/^(https?|mailto|tel):/.test(href)) Linking.openURL(href)
}
const isPressable = (node) =>
  node.tag === 'button' ||
  (node.tag === 'a' && Boolean(node.attrs.href)) ||
  handlersOf(node, 'click').length > 0 ||
  (node.listeners.click?.length ?? 0) > 0

/* Cascade */

const HEADING = (size, margin) => ({
  layout: 'block', fontWeight: '700', fontSize: size + 'em', marginTop: margin + 'em', marginBottom: margin + 'em',
})
const BROWSER_STYLES = {
  h1: HEADING(2, 0.67), h2: HEADING(1.5, 0.83), h3: HEADING(1.17, 1),
  h4: HEADING(1, 1.33), h5: HEADING(0.83, 1.67), h6: HEADING(0.67, 2.33),
  p: { layout: 'block', marginTop: '1em', marginBottom: '1em' },
  b: { fontWeight: '700' }, strong: { fontWeight: '700' },
  i: { fontStyle: 'italic' }, em: { fontStyle: 'italic' },
  u: { textDecorationLine: 'underline' }, s: { textDecorationLine: 'line-through' },
  small: { fontSize: '0.8333em' }, code: { fontFamily: 'monospace' },
  a: { textDecorationLine: 'underline' },
  button: { textAlign: 'center', isInline: true },
  ul: { layout: 'block', listStyle: 'disc', marginTop: '1em', marginBottom: '1em', paddingLeft: 40 },
  ol: { layout: 'block', listStyle: 'decimal', marginTop: '1em', marginBottom: '1em', paddingLeft: 40 },
  tr: { layout: 'flex' },
  td: { layout: 'block', flex: 1, paddingTop: 6, paddingBottom: 6 },
  th: { layout: 'block', flex: 1, paddingTop: 6, paddingBottom: 6, fontWeight: '700', textAlign: 'center' },
  hr: { layout: 'block', borderTopWidth: 1, borderTopColor: 'currentColor', marginTop: 8, marginBottom: 8 },
  fieldset: { layout: 'block', borderWidth: 2, borderColor: 'gray', paddingLeft: 12, paddingRight: 12, paddingTop: 5, paddingBottom: 10 },
}
const INLINE =
  /^(a|abbr|b|br|cite|code|em|i|kbd|label|mark|output|q|s|small|span|strong|sub|sup|time|u)$/
const ATOM = /^(button|input|textarea|select|img|svg)$/

const lastKey = ([, tests]) => {
  const test = tests.find(([k]) => k === 'id') ?? tests.find(([k]) => k === 'class') ?? tests.find(([k]) => k === 'tag')
  return test ? test[0] + ':' + test[1] : '*'
}
const index = new Map()
;(rules ?? []).forEach((rule, order) => {
  const key = lastKey(rule[0].at(-1))
  if (!index.has(key)) index.set(key, [])
  index.get(key).push({ rule, order })
})
function isInWindow(limits) {
  if (!limits) return true
  const { width, height } = Dimensions.get('window')
  const { minWidth = 0, maxWidth = Infinity, minHeight = 0, maxHeight = Infinity } = limits
  return width >= minWidth && width <= maxWidth && height >= minHeight && height <= maxHeight
}
function cascade(node) {
  const keys = ['*', 'tag:' + node.tag, 'id:' + node.attrs.id, ...classesOf(node).map((c) => 'class:' + c)]
  const dark = isDark?.()
  const found = keys
    .flatMap((key) => index.get(key) ?? [])
    .filter(({ rule }) => isInWindow(rule[4]) && matches(node, rule[0]))
    .sort((a, b) => a.rule[1] - b.rule[1] || a.order - b.order)
  return Object.assign({}, ...found.map(({ rule }) => (dark && rule[3]) || rule[2]))
}

const pick = (style, test) => Object.fromEntries(Object.entries(style).filter(([k]) => test.test(k)))
const DEFAULT_FONT = { fontSize: 16 }

// Resolves inheritance, scoped tokens and relative units. Unitless line heights stay relative.
function compute(node, context) {
  const { style } = node.attrs
  const changes = Object.entries(node.styleChanges ?? {})
    .filter(([, value]) => value !== '')
    .map(([property, value]) => declare(property, value))
  const raw = {
    ...BROWSER_STYLES[node.tag],
    ...cascade(node),
    ...(typeof style === 'string' ? inlineStyle(style) : style),
    ...Object.assign({}, ...changes),
  }
  const vars = { ...context.vars, ...pick(raw, /^--/) }
  const result = {}
  const parentSize = context.font.fontSize
  const relative = (value, size) => {
    const match = /^(-?[\d.]+)(em|vw|vh)$/.exec(value)
    if (!match) return value
    const { width, height } = Dimensions.get('window')
    return match[1] * { em: size, vw: width / 100, vh: height / 100 }[match[2]]
  }
  const scoped = (value) => {
    const match = /^var\((--[\w-]+), (.+)\)$/.exec(value)
    return match ? (vars[match[1]] ?? match[2]) : value
  }
  for (const [key, value] of Object.entries(raw)) {
    if (key.startsWith('--')) continue
    result[key] = value === 'inherit' ? context.font[key] : scoped(value)
  }
  const percent = /^([\d.]+)%$/.exec(result.fontSize)
  const size = percent
    ? (percent[1] / 100) * parentSize
    : (relative(result.fontSize, parentSize) ?? parentSize)
  if (result.fontSize !== undefined) result.fontSize = size
  for (const key of Object.keys(result))
    if (key !== 'lineHeight' || !/em$/.test(result[key])) result[key] = relative(result[key], size)
  const ink = result.color ?? context.font.color
  for (const key of Object.keys(result)) if (result[key] === 'currentColor') result[key] = ink
  return { style: result, vars }
}
function pageContext() {
  const start = { font: DEFAULT_FONT, vars: {} }
  const html = compute(new Node('html', {}, []), start)
  const below = { font: { ...start.font, ...pick(html.style, INHERITED) }, vars: html.vars }
  const body = compute(new Node('body', {}, []), below)
  const background = html.style.backgroundColor ?? body.style.backgroundColor
  return { font: { ...below.font, ...pick(body.style, INHERITED) }, vars: body.vars, background }
}
export function pageColors() {
  const { font, background } = pageContext()
  return { background, color: font.color }
}
function contextOf({ style, vars }, context) {
  return { font: { ...context.font, ...pick(style, INHERITED) }, vars }
}

/* Native output */

const INTERNAL = /^(grid|gridFlow|span|layout|isInline|justifyItems|scroll|translate|scale|rotate|listStyle|numberOfLines|fill|stroke\w*)$/
const TEXT_ONLY = /^(color|font\w+|letterSpacing|lineHeight|text\w+)$/
function nativeText(font) {
  const { listStyle, numberOfLines, ...style } = font
  if (/em$/.test(style.lineHeight)) style.lineHeight = parseFloat(style.lineHeight) * style.fontSize
  return style
}
const lines = (font) => (font.numberOfLines ? { numberOfLines: font.numberOfLines } : {})
function nativeBox(style) {
  const result = Object.fromEntries(
    Object.entries(style).filter(([k]) => !INTERNAL.test(k) && !TEXT_ONLY.test(k)),
  )
  if (style.layout === 'flex') result.flexDirection ??= 'row'
  else {
    delete result.flexDirection
    delete result.flexWrap
  }
  if (style.layout === 'grid') {
    result.alignItems = style.justifyItems ?? 'stretch'
    if (style.alignContent) result.justifyContent = style.alignContent
    delete result.alignContent
  }
  if (style.layout !== 'flex' && style.layout !== 'grid') delete result.alignItems
  const moves = [style.translate, style.rotate, style.scale].filter(Boolean).flat()
  if (moves.length) result.transform = moves
  else if (!result.transform) delete result.transform
  return result
}
function nativeProps(node) {
  const props = {}
  for (const [key, value] of Object.entries(node.attrs)) {
    if (key === 'aria-label') props.accessibilityLabel = value
    else if (key === 'aria-pressed' || key === 'aria-current')
      props['aria-selected'] = String(value) !== 'false'
    else if (/^aria-(hidden|checked|disabled|expanded|selected|busy|modal)$/.test(key))
      props[key] = String(value) !== 'false'
    else if (key === 'aria-live' || key === 'role') props[key] = value
  }
  if (node.attrs.id) props.nativeID = node.attrs.id
  return props
}

const isShown = (child) => child != null && typeof child !== 'boolean' && child !== ''
// 'text' can sit inside one Text, 'atom' is an inline box such as a button, 'block' takes a full row.
function levelOf(child, context) {
  if (!isNode(child)) return React.isValidElement(child) ? 'block' : 'text'
  const computed = compute(child, context)
  const { style } = computed
  if (ATOM.test(child.tag) && (style.isInline ?? true)) return 'atom'
  if (style.isInline === false || (style.layout && !style.isInline) || style.position === 'absolute') return 'block'
  if (style.isInline && style.layout) return 'atom'
  if (!INLINE.test(child.tag)) return 'block'
  const inner = contextOf(computed, context)
  return child.children.filter(isShown).every((c) => levelOf(c, inner) === 'text') ? 'text' : 'atom'
}

const JUSTIFY = { center: 'center', right: 'flex-end' }
function visibleChildren(node, context) {
  return node.children.filter(
    (c) => isShown(c) && !(isNode(c) && (c.hidden || compute(c, context).style.display === 'none')),
  )
}
// An empty box without a size lets its own top and bottom margins collapse together.
const isHollow = (node, style) =>
  /^(div|section|article|ul|ol|p)$/.test(node.tag) &&
  !node.children.some(isShown) &&
  !Object.keys(style).some((key) => /^(height|minHeight|padding|border\w*Width|position|aspectRatio)/.test(key) && style[key])
// Lays out block content: text runs share a Text, inline boxes share a wrapping row.
function flow(children, context) {
  const runs = []
  for (const child of children) {
    const level = levelOf(child, context)
    const last = runs.at(-1)
    if (level !== 'block' && last?.isInline) {
      last.items.push(child)
      if (level === 'atom') last.hasAtoms = true
    } else runs.push({ isInline: level !== 'block', hasAtoms: level === 'atom', items: [child] })
  }
  let marginAbove = 0
  return runs.map(({ isInline, hasAtoms, items }, key) => {
    if (!isInline) {
      const [child] = items
      const margins = isNode(child) ? compute(child, context).style : {}
      const above = marginAbove
      const below = margins.marginBottom > 0 ? margins.marginBottom : 0
      if (isNode(child) && isHollow(child, margins)) {
        marginAbove = Math.max(above, below, margins.marginTop > 0 ? margins.marginTop : 0)
        return React.createElement(View, { key, style: { height: marginAbove - above } })
      }
      marginAbove = below
      return show(child, key, context, { collapse: above })
    }
    marginAbove = 0
    if (!hasAtoms) return textRun(items, key, context)
    const row = {
      flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: JUSTIFY[context.font.textAlign],
    }
    return React.createElement(
      View,
      { key, style: row },
      items.map((item, i) => show(item, i, context, { isItem: true })),
    )
  })
}
function textRun(items, key, context) {
  return React.createElement(
    Text,
    { key, style: nativeText(context.font), ...lines(context.font) },
    ...items.map((item, i) => show(item, i, context, { isText: true })),
  )
}

const trackStyle = (track) =>
  track?.fr
    ? { flexGrow: track.fr, flexShrink: 1, flexBasis: 0, minWidth: 0 }
    : track === 'auto'
      ? { flexShrink: 0 }
      : { width: track }
// ponytail: auto columns size per row, not per column. Give them a fixed width if rows must align.
function gridRows(children, style, context) {
  const isColumn = style.gridFlow === 'column' && !style.grid
  const tracks = isColumn ? children.map(() => ({ fr: 1 })) : style.grid
  const rows = []
  let row = [],
    used = 0
  const flush = () => {
    while (used < tracks.length) row.push({ size: trackStyle(tracks[used++]) })
    rows.push(row)
    row = []
    used = 0
  }
  for (const child of children) {
    const wanted = isNode(child) ? compute(child, context).style.span : 1
    const width = wanted === 'all' ? tracks.length : Math.min(wanted ?? 1, tracks.length)
    if (row.length && used + width > tracks.length) flush()
    const covered = tracks.slice(used, used + width)
    const share = covered.reduce((sum, t) => sum + (t?.fr ?? 0), 0)
    row.push({ child, size: trackStyle(width > 1 ? { fr: share || width } : covered[0]) })
    used += width
    if (used === tracks.length) flush()
  }
  if (row.length) flush()
  return rows.map((cells, key) =>
    React.createElement(
      View,
      { key, style: { flexDirection: 'row', alignItems: style.alignItems ?? 'stretch', columnGap: style.columnGap } },
      cells.map(({ child, size }, i) =>
        React.createElement(
          View,
          { key: i, style: { ...size, alignItems: style.justifyItems ?? 'stretch' } },
          child === undefined ? null : show(child, i, context, { isCell: true }),
        ),
      ),
    ),
  )
}
function contentOf(node, style, context) {
  const children = visibleChildren(node, context)
  const isGrid = style.layout === 'grid'
  if (isGrid && Array.isArray(style.grid ?? (style.gridFlow === 'column' ? [] : null)) && children.length)
    return gridRows(children, style, context)
  if (style.layout === 'flex' || isGrid) {
    const fit = isGrid && style.grid?.fit
    return children.map((child, key) =>
      isNode(child) || React.isValidElement(child)
        ? show(child, key, context, { isItem: !isGrid || Boolean(fit), fit })
        : textRun([child], key, context),
    )
  }
  return flow(children, context)
}

const CONTENT_STYLE = /^(padding\w*|\w*[gG]ap|flexDirection|flexWrap|alignItems|justifyContent|alignContent)$/
function boxFor(node, key, style, computed, context) {
  const inner = contextOf(computed, context)
  const { layout, scroll } = computed.style
  if (computed.style.grid?.fit) Object.assign(style, { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'stretch' })
  const props = { key, ...nativeProps(node), style }
  const content = contentOf(node, computed.style, inner)
  if (node.tag === 'li' && inner.font.listStyle !== 'none' && !layout) {
    const place = node.parentNode?.children.filter((c) => c.tag === 'li').indexOf(node) + 1
    content.unshift(
      React.createElement(
        Text,
        { key: 'marker', style: { ...nativeText(inner.font), position: 'absolute', right: '100%', paddingRight: 8 } },
        inner.font.listStyle === 'decimal' ? place + '.' : '\u2022',
      ),
    )
  }
  const isBounded = style.height !== undefined || style.maxHeight !== undefined
  if (scroll === 'x' || (scroll === 'y' && isBounded)) {
    const outer = pick(style, /^/)
    for (const name of Object.keys(outer)) if (CONTENT_STYLE.test(name)) delete outer[name]
    return React.createElement(
      ScrollView,
      { ...props, style: outer, horizontal: scroll === 'x', contentContainerStyle: pick(style, CONTENT_STYLE) },
      content,
    )
  }
  if (isPressable(node)) return React.createElement(Press, { ...props, node }, content)
  return React.createElement(View, props, content)
}

function Press({ node, as = Pressable, children, ...props }) {
  const navigate = React.useContext(Navigation)
  return React.createElement(
    as,
    {
      accessibilityRole: node.tag === 'a' ? 'link' : 'button',
      ...props,
      disabled: Boolean(node.disabled),
      onPress: () => press(node, navigate),
    },
    children,
  )
}

const KEYBOARDS = { number: 'decimal-pad', email: 'email-address', tel: 'phone-pad', url: 'url' }
const HINTS = { date: 'YYYY-MM-DD', time: 'HH:MM', 'datetime-local': 'YYYY-MM-DDTHH:MM', month: 'YYYY-MM' }
const INPUT_MODES = { numeric: 'number-pad', decimal: 'decimal-pad' }
function useRedraw() {
  return React.useReducer((n) => n + 1, 0)[1]
}
// Drafts rebuild their nodes on each render, so typed or chosen values carry over to the new node.
function useKept(node, name) {
  const kept = React.useRef({ node })
  if (kept.current.node !== node && node.attrs[name] === undefined && kept.current.value !== undefined)
    node.attrs[name] = kept.current.value
  kept.current.node = node
  const redraw = useRedraw()
  return (value) => {
    kept.current.value = value
    node[name] = value
    redraw()
  }
}
function Field({ node, style, ...props }) {
  const keep = useKept(node, 'value')
  const committed = React.useRef(node.value)
  const { type, inputMode, maxLength, rows, placeholder, readOnly } = node.attrs
  const isLong = node.tag === 'textarea'
  const commit = () => {
    if (committed.current === node.value) return
    committed.current = node.value
    emit(node, 'change')
  }
  return React.createElement(TextInput, {
    ...props,
    ref: (native) => {
      node.native = native
    },
    style,
    value: node.value,
    multiline: isLong,
    numberOfLines: isLong && rows ? Number(rows) : undefined,
    maxLength: maxLength == null ? undefined : Number(maxLength),
    editable: !node.disabled && !readOnly,
    secureTextEntry: type === 'password',
    keyboardType: INPUT_MODES[inputMode] ?? KEYBOARDS[type] ?? 'default',
    autoCapitalize: /^(email|url|password)$/.test(type) ? 'none' : undefined,
    placeholder: placeholder ?? HINTS[type],
    onChangeText(text) {
      keep(text)
      emit(node, 'input')
    },
    onFocus: () => emit(node, 'focus'),
    onBlur() {
      commit()
      emit(node, 'blur')
    },
    onSubmitEditing: isLong
      ? undefined
      : () => {
          commit()
          const form = node.closest('form')
          if (emit(node, 'keydown', { key: 'Enter' }) && form) submit(form)
        },
  })
}
function Toggle({ node, color, ...props }) {
  const keep = useKept(node, 'checked')
  function change(checked) {
    if (node.type === 'radio') {
      let root = node
      while (root.parentNode) root = root.parentNode
      for (const other of root.querySelectorAll('input[type="radio"]'))
        if (other !== node && other.name === node.name) other.checked = false
    }
    keep(checked)
    emit(node, 'click')
    emit(node, 'input')
    emit(node, 'change')
  }
  const { accessibilityLabel } = props
  if (node.type === 'checkbox')
    return React.createElement(Switch, {
      ...props, style: undefined, accessibilityLabel, value: Boolean(node.checked), disabled: Boolean(node.disabled), onValueChange: change,
    })
  return React.createElement(
    Pressable,
    {
      ...props, style: { padding: 12 }, accessibilityRole: 'radio', 'aria-checked': Boolean(node.checked),
      disabled: Boolean(node.disabled), onPress: () => change(true),
    },
    React.createElement(Text, { style: { color, fontSize: 20 } }, node.checked ? '\u25c9' : '\u25cb'),
  )
}
const CHOICES = { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0, 0, 0, 0.5)' }
function Select({ node, style, font, ...props }) {
  const [isOpen, setOpen] = React.useState(false)
  const keep = useKept(node, 'value')
  const text = nativeText(font)
  const chosen = node.options.find((o) => o.value === node.value)
  const sheet = { maxHeight: '70%', backgroundColor: isDark?.() ? '#1c1c1e' : '#ffffff' }
  const ink = { ...text, color: isDark?.() ? '#ffffff' : '#111111' }
  return React.createElement(
    React.Fragment,
    null,
    React.createElement(
      Pressable,
      { ...props, style: { justifyContent: 'center', ...style }, accessibilityRole: 'combobox', disabled: Boolean(node.disabled), onPress: () => setOpen(true) },
      React.createElement(Text, { style: text, numberOfLines: 1 }, (chosen?.textContent ?? '') + '  \u25be'),
    ),
    React.createElement(
      Modal,
      { visible: isOpen, transparent: true, animationType: 'fade', onRequestClose: () => setOpen(false) },
      React.createElement(
        Pressable,
        { style: CHOICES, accessibilityLabel: 'Close', onPress: () => setOpen(false) },
        React.createElement(
          ScrollView,
          { style: sheet },
          node.options.filter((o) => !o.hidden).map((option, key) =>
            React.createElement(
              Pressable,
              {
                key, accessibilityRole: 'menuitem', 'aria-selected': option === chosen, disabled: Boolean(option.disabled), style: { padding: 16 },
                onPress() {
                  setOpen(false)
                  keep(option.value)
                  emit(node, 'input')
                  emit(node, 'change')
                },
              },
              React.createElement(Text, { style: { ...ink, fontWeight: option === chosen ? '700' : '400' } }, option.textContent),
            ),
          ),
        ),
      ),
    ),
  )
}
function Details({ node, context, ...props }) {
  const redraw = useRedraw()
  const isSummary = (c) => isNode(c) && c.tag === 'summary'
  const children = visibleChildren(node, context)
  const summary = children.find(isSummary)
  const summaryStyle = summary ? compute(summary, context).style : {}
  const hasMarker = summaryStyle.listStyle !== 'none' && !summaryStyle.layout
  function toggle() {
    node.open = !node.open
    redraw()
    emit(node, 'toggle')
  }
  return React.createElement(
    View,
    props,
    React.createElement(
      Pressable,
      { accessibilityRole: 'button', 'aria-expanded': Boolean(node.open), onPress: toggle, style: { flexDirection: 'row' } },
      hasMarker && React.createElement(Text, { style: { ...nativeText(context.font), width: 17 } }, node.open ? '\u25be' : '\u25b8'),
      summary ? show(summary, 0, context, { isItem: true }) : React.createElement(Text, { style: nativeText(context.font) }, 'Details'),
    ),
    node.open ? flow(children.filter((c) => c !== summary), context) : null,
  )
}
function dialogFor(node, key, style, computed, context) {
  const isSheet = style.bottom === 0 || (style.marginTop === 'auto' && style.marginBottom !== 'auto')
  const backdrop = { flex: 1, justifyContent: isSheet ? 'flex-end' : 'center', backgroundColor: 'rgba(0, 0, 0, 0.5)' }
  const { position, top, right, bottom, left, ...panel } = style
  return React.createElement(
    Modal,
    { key, visible: Boolean(node.open), transparent: true, animationType: 'fade', onRequestClose: () => node.close() },
    React.createElement(View, { style: backdrop }, boxFor(node, 0, { backgroundColor: isDark?.() ? '#1c1c1e' : '#ffffff', ...panel }, computed, context)),
  )
}

function show(value, key, context, place = {}) {
  if (!isShown(value)) return null
  if (React.isValidElement(value)) return value.key == null ? React.cloneElement(value, { key }) : value
  if (typeof value !== 'object')
    return place.isText ? String(value) : textRun([value], key, context)
  if (!isNode(value)) throw new Error('Expected text, a React element or a node from element()')
  const node = value
  if (node.hidden) return null
  const computed = compute(node, context)
  const css = computed.style
  if (css.display === 'none') return null
  const inner = contextOf(computed, context)
  const style = nativeBox(css)
  // Browsers let flex items shrink by default. React Native does not, which pushes text off screen.
  if (place.isItem && style.flex === undefined) style.flexShrink ??= 1
  if (place.fit) Object.assign(style, { flexGrow: 1, flexBasis: place.fit })
  if (place.collapse > 0 && style.marginTop > 0) style.marginTop = Math.max(0, style.marginTop - place.collapse)
  const props = { key: node.attrs.key ?? key, ...nativeProps(node), style }
  const { tag } = node
  if (tag === 'br') return place.isText ? '\n' : null
  if (tag === 'svg') return renderers.svg?.(node, key, (n) => compute(n, inner).style, { ...style, color: inner.font.color }) ?? null
  if (tag === 'img') {
    const size = pick(node.attrs, /^(width|height)$/)
    for (const side of Object.keys(size)) size[side] = parseFloat(size[side])
    const { src } = node.attrs
    return React.createElement(Image, {
      ...props, style: { ...size, ...style }, source: typeof src === 'string' ? { uri: src } : src, accessibilityLabel: node.alt || undefined,
    })
  }
  if (tag === 'input' && /^(checkbox|radio)$/.test(node.type))
    return React.createElement(Toggle, { ...props, node, color: inner.font.color })
  if (tag === 'input' && /^(file|range|color|hidden)$/.test(node.type)) return null
  if (tag === 'input' || tag === 'textarea') {
    // iOS clips single-line inputs that set a line height.
    const { lineHeight, ...text } = nativeText(inner.font)
    return React.createElement(Field, { ...props, node, style: { ...text, ...style } })
  }
  if (tag === 'select') return React.createElement(Select, { ...props, node, font: inner.font })
  if (tag === 'details') return React.createElement(Details, { ...props, node, context: inner })
  if (tag === 'dialog') return dialogFor(node, key, style, computed, context)
  if (tag === 'button') style.justifyContent ??= css.layout === 'flex' ? undefined : 'center'
  const children = visibleChildren(node, inner)
  const isOnlyText =
    children.length > 0 && !/^(flex|grid)$/.test(css.layout) && !css.scroll && tag !== 'button' && tag !== 'li' &&
    children.every((c) => levelOf(c, inner) === 'text')
  if (place.isText || (isOnlyText && (INLINE.test(tag) || !isPressable(node)))) {
    const text = place.isText ? { ...nativeText(inner.font), ...pick(style, /^(backgroundColor|opacity)$/) } : { ...nativeText(inner.font), ...style }
    const content = children.map((c, i) => show(c, i, inner, { isText: true }))
    const textProps = { ...props, style: text, ...lines(inner.font) }
    return isPressable(node)
      ? React.createElement(Press, { ...textProps, node, as: Text }, ...content)
      : React.createElement(Text, textProps, ...content)
  }
  return boxFor(node, props.key, style, computed, context)
}

export function display(value) {
  const context = pageContext()
  if (Array.isArray(value)) return flow(value.flat(Infinity).filter(isShown).filter((c) => !c.hidden), context)
  return show(value, 0, context)
}

const none = []
export function useFactory(build, props) {
  const { args = none, showArgs = none, dependencies } = props
  const redraw = useRedraw()
  useWindowDimensions()
  useColorScheme()
  const root = React.useMemo(() => {
    const result = build(element, dependencies ?? {}, args)
    result.show?.(...showArgs)
    return isNode(result) ? result : result.element
  }, [args, showArgs, dependencies, build])
  React.useEffect(() => {
    root.update = redraw
    return () => {
      root.update = undefined
    }
  }, [root, redraw])
  return display(root)
}
