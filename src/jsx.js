import postcss from 'postcss'
import { serialize } from 'parse5'
import { attribute, elementsIn, isElement, isRemote, textOf } from './html.js'

const INLINE_TAGS = new Set(
  'a abbr b bdi bdo br button cite code data del dfn em i iframe img input ins kbd label mark meter object output picture progress q s samp select small span strong sub sup svg textarea time u var video audio canvas'.split(' '),
)
const LANDMARKS = /^(header|nav|section|article|aside|footer|form|dialog)$/
const COMPONENT_ELEMENTS = 4
const REPEATED_ITEMS = 3
const REPEATED_SIMPLE_ITEMS = 5
const MAX_FIELDS = 10
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'

const names = (text) => Object.fromEntries(text.split(' ').map((name) => [name.toLowerCase(), name]))
const RENAMED = { class: 'className', for: 'htmlFor', 'accept-charset': 'acceptCharset', 'http-equiv': 'httpEquiv' }
const CAMEL = names(
  'accessKey allowFullScreen autoCapitalize autoComplete autoCorrect autoFocus autoPlay cellPadding cellSpacing charSet colSpan contentEditable controlsList crossOrigin dateTime disablePictureInPicture encType enterKeyHint fetchPriority formAction formEncType formMethod formNoValidate formTarget frameBorder hrefLang inputMode isMap itemProp itemScope itemType maxLength minLength noModule noValidate playsInline popoverTarget popoverTargetAction readOnly referrerPolicy rowSpan spellCheck srcDoc srcLang srcSet tabIndex useMap',
)
const PLAIN = new Set(
  'accept action align alt async border cite checked cols color content controls coords data decoding default dir disabled download draggable headers height hidden high href id inert integrity is kind label lang list loading loop low max media method min multiple muted name nonce open optimum part pattern placeholder popover poster preload rel required reversed role rows sandbox scope selected shape size sizes slot span src start step style summary target title translate type value width wrap'.split(' '),
)
const BOOLEAN = new Set(
  'allowfullscreen async autofocus autoplay checked controls default disabled formnovalidate hidden inert ismap itemscope loop multiple muted nomodule novalidate open playsinline readonly required reversed selected'.split(' '),
)
const NUMBER = new Set('cols colspan maxlength minlength rows rowspan size span start tabindex'.split(' '))
const LINKS = new Set(['href', 'src', 'poster', 'action', 'data'])

const camel = (name) => name.replace(/[-:]+([a-z0-9])/g, (_, c) => c.toUpperCase())
const words = (text) => text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').split(/[^a-zA-Z0-9]+/).filter(Boolean)
export const pascal = (text) => words(text).map((w) => w[0].toUpperCase() + w.slice(1)).join('').replace(/^\d/, 'Page$&')
export const kebab = (text) => words(text.replace(/([a-z0-9])([A-Z])/g, '$1-$2')).join('-').toLowerCase()
const string = (value) => JSON.stringify(value).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')

// Finds the names whose CSS makes them inline, or keeps their spaces, because there a space between tags is visible.
export function spacingRules(sheets) {
  const inline = new Set()
  const pre = new Set()
  for (const css of sheets)
    postcss.parse(css).walkDecls(/^(display|white-space)$/, (declaration) => {
      const target = declaration.prop === 'display' ? /inline/ : /pre|break-spaces/
      if (!target.test(declaration.value) || !declaration.parent.selectors) return
      for (const selector of declaration.parent.selectors) {
        const last = selector.trim().split(/[\s>+~]+/).at(-1).replace(/:[\w-]+(\(.*\))?/g, '')
        for (const name of last.match(/[.#]?[\w-]+/g) ?? []) (declaration.prop === 'display' ? inline : pre).add(name)
      }
    })
  const has = (set, node) =>
    set.has(node.tagName) || set.has('#' + attribute(node, 'id')) ||
    (attribute(node, 'class') ?? '').split(/\s+/).some((name) => set.has('.' + name))
  return {
    isInline: (node) => !isElement(node) || INLINE_TAGS.has(node.tagName) || has(inline, node),
    keepsSpaces: (node) => /^(pre|textarea)$/.test(node.tagName) || has(pre, node),
  }
}

function styleObject(text, note) {
  const entries = []
  let hasVariable = false
  postcss.parse(`a{${text}}`).walkDecls(({ prop, value, important }) => {
    if (important) note(`!important in a style attribute is lost: ${prop}`)
    if (prop.startsWith('--')) hasVariable = true
    const key = prop.startsWith('--') ? prop : camel(prop.replace(/^-ms-/, 'ms-'))
    entries.push(`${string(key)}: ${string(value)}`)
  })
  return `{${entries.join(', ')}}${hasVariable ? ' as CSSProperties' : ''}`
}

// Writes one page as React components. `link` changes local addresses, `handler` takes over inline event attributes.
export function pageComponents(body, pageName, { spacing, link, handler, note }) {
  const components = []
  const used = new Set([pageName, 'Fragment', 'CSSProperties', 'Page'])

  function unique(base) {
    const name = base || 'Part'
    let result = name
    for (let i = 2; used.has(result); i++) result = name + i
    used.add(result)
    return result
  }

  function attributes(node) {
    const isSvg = node.namespaceURI === SVG_NAMESPACE
    const isField = /^(input|textarea)$/.test(node.tagName)
    const isCheckable = /^(checkbox|radio)$/.test(attribute(node, 'type') ?? '')
    const result = []
    for (const { name, value, prefix } of node.attrs) {
      if (prefix === 'xmlns' || (name === 'xmlns' && isSvg)) continue
      if (prefix) {
        result.push([camel(prefix + '-' + name), string(value)])
        continue
      }
      if (/^on[a-z]+$/.test(name)) {
        const marker = handler(node, name, value)
        if (marker && !result.some(([key]) => key === 'data-on')) result.push(['data-on', string(marker)])
        continue
      }
      if (name === 'style') {
        result.push(['style', styleObject(value, note)])
        continue
      }
      if (node.tagName === 'option' && name === 'selected') continue
      if (isField && !isCheckable && name === 'value') {
        result.push(['defaultValue', string(value)])
        continue
      }
      if (node.tagName === 'input' && name === 'checked') {
        result.push(['defaultChecked', 'true'])
        continue
      }
      if (/^javascript:/i.test(value.trim()) && LINKS.has(name)) note('React blocks javascript: links: ' + value)
      const key = RENAMED[name] ?? (isSvg && !/^(data|aria)-/.test(name) ? CAMEL[name] ?? camel(name) : CAMEL[name] ?? name)
      if (BOOLEAN.has(name)) result.push([key, 'true'])
      else if (NUMBER.has(name) && /^-?\d+$/.test(value)) result.push([key, value])
      else if (name === 'popover') result.push([key, string(value || 'auto')])
      else result.push([key, string(LINKS.has(name) ? link(value) : value)])
    }
    if (node.tagName === 'select') {
      const options = elementsIn(node).filter((o) => o.tagName === 'option' && attribute(o, 'selected') !== undefined)
      const values = options.map((o) => attribute(o, 'value') ?? textOf(o).trim())
      if (values.length) result.push(['defaultValue', attribute(node, 'multiple') === undefined ? string(values.at(-1)) : JSON.stringify(values)])
    }
    if (node.tagName === 'textarea' && textOf(node)) result.push(['defaultValue', string(textOf(node))])
    return result
  }

  // Spaces that the browser would show are kept. Line breaks between blocks are only source formatting.
  function childrenOf(node, keepsSpaces) {
    if (node.tagName === 'textarea') return []
    if (keepsSpaces) return node.childNodes.map((c) => (isElement(c) ? c : c.value))
    const isBlock = !spacing.isInline(node)
    const items = node.childNodes
    return items.flatMap((child, i) => {
      if (isElement(child)) return [child]
      const before = items[i - 1]
      const after = items[i + 1]
      let text = child.value.replace(/[ \t\r\n\f]+/g, ' ')
      if (before ? !spacing.isInline(before) : isBlock) text = text.replace(/^ /, '')
      if (after ? !spacing.isInline(after) : isBlock) text = text.replace(/ $/, '')
      return text ? [text] : []
    })
  }

  const shape = (node, keepsSpaces) => {
    if (!isElement(node)) return node === ' ' ? 's' : 't'
    const keeps = keepsSpaces || spacing.keepsSpaces(node)
    return `${node.tagName}(${childrenOf(node, keeps).map((c) => shape(c, keeps)).join()})`
  }

  const textCode = (text) => (/[{}<>&\u00a0\n\t]| {2}/.test(text) ? `{${string(text)}}` : text)
  const attributeCode = (key, value) => {
    const isPlainString = /^"[^"\\&{}]*"$/.test(value)
    const isKnown = key.includes('-') || PLAIN.has(key) || Object.values(CAMEL).includes(key) || Object.values(RENAMED).includes(key) || /^(default|xlink|xml)[A-Z]/.test(key)
    return [isKnown, value === 'true' ? key : isPlainString ? `${key}=${value}` : `${key}={${value}}`]
  }

  // Draws one element from copies with the same shape. Values that differ between the copies become fields.
  function draw(copies, fields, keepsSpaces, parentTag = '') {
    const [node] = copies
    if (!isElement(node)) {
      if (copies.every((c) => c === node)) return textCode(node)
      return `{${fields.add(/^h[1-6]$/.test(parentTag) ? 'title' : 'text', copies.map(string))}}`
    }
    const tag = node.tagName
    const isSvg = node.namespaceURI === SVG_NAMESPACE
    const keeps = keepsSpaces || spacing.keepsSpaces(node)
    const lists = copies.map((copy) => new Map(attributes(copy)))
    const keys = [...new Set(lists.flatMap((list) => [...list.keys()]))]
    const code = keys.map((key) => {
      const values = lists.map((list) => list.get(key) ?? 'undefined')
      const value = values.every((v) => v === values[0]) ? values[0] : fields.add(camel(key), values)
      const [isKnown, text] = attributeCode(key, value)
      return isKnown || isSvg ? text : `{...{${string(key)}: ${value}}}`
    })
    const isRaw = tag === 'template' || tag === 'script'
    if (isRaw) code.push(`dangerouslySetInnerHTML={{ __html: ${string(tag === 'script' ? textOf(node) : serialize(node))} }}`)
    const open = [tag, ...code].join(' ')
    const inner = isRaw ? '' : children(copies, fields, keeps, tag)
    return inner ? `<${open}>${inner}</${tag}>` : `<${open} />`
  }

  function children(copies, fields, keepsSpaces, tag) {
    const lists = copies.map((copy) => childrenOf(copy, keepsSpaces))
    if (copies.length > 1) return lists[0].map((_, i) => draw(lists.map((l) => l[i]), fields, keepsSpaces, tag)).join('')
    const [list] = lists
    let result = ''
    for (let i = 0; i < list.length; i++) {
      const run = repeated(list, i, keepsSpaces)
      const mapped = run && mapCode(run, keepsSpaces)
      if (mapped) {
        result += mapped
        i = run.end
      } else result += isElement(list[i]) ? part(list[i], keepsSpaces) : textCode(list[i])
    }
    return result
  }

  function repeated(list, from, keepsSpaces) {
    if (!isElement(list[from]) || /^(script|template)$/.test(list[from].tagName)) return
    const first = shape(list[from], keepsSpaces)
    const items = [list[from]]
    const hasSpaces = list[from + 1] === ' '
    const step = hasSpaces ? 2 : 1
    let end = from
    for (let i = from + step; i < list.length; i += step) {
      if (!isElement(list[i]) || (hasSpaces && list[i - 1] !== ' ') || shape(list[i], keepsSpaces) !== first) break
      items.push(list[i])
      end = i
    }
    const needed = elementsIn(list[from]).length ? REPEATED_ITEMS : REPEATED_SIMPLE_ITEMS
    if (items.length < needed) return
    const hasTrailingSpace = hasSpaces && list[end + 1] === ' '
    return { items, hasSpaces, end: hasTrailingSpace ? end + 1 : end }
  }

  const lists = []
  function mapCode({ items, hasSpaces }, keepsSpaces) {
    const columns = new Map()
    const fields = {
      add(base, values) {
        for (const [name, known] of columns) if (known.join('\0') === values.join('\0')) return 'item.' + name
        let name = base
        for (let i = 2; columns.has(name); i++) name = base + i
        columns.set(name, values)
        return 'item.' + name
      },
    }
    const body = draw(items, fields, keepsSpaces)
    if (!columns.size || columns.size > MAX_FIELDS) return
    const keyField = [...columns].find(([, v]) => v.every((x) => x.startsWith('"')) && new Set(v).size === v.length)?.[0]
    const label = attribute(items[0].parentNode, 'id') ?? attribute(items[0].parentNode, 'aria-label') ?? attribute(items[0].parentNode, 'class')?.trim().split(/\s+/)[0] ?? items[0].tagName
    const name = unique((camel(kebab(label)) || 'list').replace(/^\d/, 'list$&') + 'Items')
    const rows = items.map((_, i) => `{${[...columns].map(([key, v]) => `${key}: ${v[i]}`).join(', ')}}`)
    lists.at(-1).push(`const ${name} = [${rows.join(', ')}] as const;`)
    const keyed = body.replace(/^<([\w-]+)/, `<$1 key={${keyField ? 'item.' + keyField : 'index'}}`)
    const params = keyField ? '(item)' : '(item, index)'
    return hasSpaces ? `{${name}.flatMap(${params} => [${keyed}, ' '])}` : `{${name}.map(${params} => ${keyed})}`
  }

  function componentName(node) {
    const heading = elementsIn(node).find((e) => /^h[1-6]$/.test(e.tagName))
    const label = [attribute(node, 'id'), attribute(node, 'aria-label'), heading && textOf(heading), attribute(node, 'class')?.split(/\s+/)[0]]
      .find((text) => text && words(text).length)
    // A header named after its heading would read like the section it belongs to.
    const suffix = node.tagName === 'header' && label && label === (heading && textOf(heading)) ? ' header' : ''
    const name = pascal(words(label ?? '').slice(0, 4).join(' ') + suffix)
    return unique(name || pascal(node.tagName))
  }

  const owners = []
  function component(name, drawBody) {
    lists.push([])
    owners.push([])
    const inner = drawBody()
    const constants = lists.pop()
    const uses = owners.pop()
    return { name, constants, inner, uses }
  }
  function part(node, keepsSpaces) {
    if (!LANDMARKS.test(node.tagName) || elementsIn(node).length < COMPONENT_ELEMENTS) return draw([node], undefined, keepsSpaces)
    const name = componentName(node)
    components.push(component(name, () => draw([node], undefined, keepsSpaces)))
    owners.at(-1).push(name)
    return `<${name} />`
  }

  const keepsBodySpaces = spacing.keepsSpaces(body)
  const content = childrenOf(body, keepsBodySpaces)
  const page = component(pageName, () => children([body], undefined, keepsBodySpaces))
  page.isList = content.length !== 1 || !isElement(content[0])
  return { page, components }
}

export const componentCode = ({ name, constants, inner, isList }, { keyword = 'function', setup = '' } = {}) =>
  `${constants.join('\n')}\n\n${keyword} ${name}() {${setup}\nreturn ${!inner ? 'null' : isList ? `<>${inner}</>` : inner};\n}`
