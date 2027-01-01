import { parse } from 'parse5'

const CLASSIC = /^(|text\/javascript|application\/javascript|module)$/
const REMOTE = /^(https?:)?\/\//
export const isRemote = (url) => REMOTE.test(url)
export const isElement = (node) => Boolean(node.tagName)
export const attribute = (node, name) => node.attrs.find((a) => a.name === name && !a.prefix)?.value
export const textOf = (node) => (node.childNodes ?? []).map((c) => c.value ?? textOf(c)).join('')
export const elementsIn = (node) => node.childNodes.filter(isElement).flatMap((c) => [c, ...elementsIn(c)])

// Takes stylesheets and scripts out of the page, in document order, and leaves only markup in the tree.
export function readPage(source) {
  const tree = parse(source, { sourceCodeLocationInfo: true })
  const html = tree.childNodes.find((n) => n.tagName === 'html')
  const [head, body] = ['head', 'body'].map((tag) => html.childNodes.find((n) => n.tagName === tag))
  if (!body) throw Error('Pages that use frameset can not be converted')
  const styles = []
  const scripts = []
  function collect(node) {
    node.childNodes = node.childNodes.filter((child) => {
      if (!isElement(child)) return child.nodeName === '#text'
      const line = child.sourceCodeLocation?.startLine ?? 1
      const media = attribute(child, 'media')
      if (child.tagName === 'style') {
        styles.push({ code: textOf(child), media, line })
        return false
      }
      const rel = (attribute(child, 'rel') ?? '').toLowerCase().split(/\s+/)
      if (child.tagName === 'link' && rel.includes('stylesheet') && !rel.includes('alternate')) {
        const href = attribute(child, 'href') ?? ''
        if (isRemote(href)) return head.childNodes.includes(child) || (head.childNodes.push(child), false)
        styles.push({ href, media, line })
        return false
      }
      const type = (attribute(child, 'type') ?? '').toLowerCase()
      if (child.tagName === 'script' && (CLASSIC.test(type) || type === 'importmap')) {
        const src = attribute(child, 'src')
        const isLate = src !== undefined && attribute(child, 'defer') !== undefined
        // parse5 counts the line of the tag. Code starts where the text node starts.
        const codeLine = child.childNodes[0]?.sourceCodeLocation?.startLine ?? line
        scripts.push({ src, code: textOf(child), type, line, codeLine, isLate })
        return false
      }
      if (child.tagName === 'noscript') return false
      collect(child)
      return true
    })
    // Removing a script leaves two pieces of text side by side.
    node.childNodes = node.childNodes.reduce((merged, child) => {
      const last = merged.at(-1)
      if (!isElement(child) && last && !isElement(last)) last.value += child.value
      else merged.push(child)
      return merged
    }, [])
  }
  collect(head)
  collect(body)
  return {
    html, head, body, styles,
    scripts: [...scripts.filter((s) => !s.isLate), ...scripts.filter((s) => s.isLate)],
    isQuirky: tree.mode === 'quirks',
  }
}
