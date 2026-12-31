const MAX_DEPTH = 12
const MAX_LENGTH = 8192
const DARK_ROOT = /^(:root|html)?(\.dark|\[data-(theme|mode|color-scheme)=["']?dark["']?\])$/
export const isRoot = (selector = '') =>
  selector.split(',').every((s) => /^(:root|html)$/.test(s.trim()) || DARK_ROOT.test(s.trim()))

const nested = '((?:[^(),]|\\([^()]*\\))+)'
const LIGHT_DARK = new RegExp(`light-dark\\(${nested},${nested}\\)`, 'g')
const MIX = /color-mix\(in srgb,\s*#([0-9a-f]{6})\s+(\d+)%,\s*(?:#([0-9a-f]{6})|transparent)\)/gi

function mix(_, a, weight, b) {
  const channels = (hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16))
  if (!b) return `rgba(${channels(a).join(', ')}, ${weight / 100})`
  const under = channels(b)
  return (
    '#' +
    channels(a)
      .map((c, i) => Math.round((c * weight + under[i] * (100 - weight)) / 100))
      .map((c) => c.toString(16).padStart(2, '0'))
      .join('')
  )
}

// Page-level tokens resolve at build time. Tokens redefined by other selectors are listed in `scoped`.
export function tokensFor(roots, dark) {
  const light = new Map(),
    night = new Map(),
    scoped = new Set()
  for (const root of roots)
    root.walkDecls(/^--/, (d) => {
      const { selector, parent } = d.parent
      const media = parent?.type === 'atrule' && parent.name === 'media' ? parent.params : ''
      if (!isRoot(selector)) scoped.add(d.prop)
      else if (/prefers-color-scheme:\s*dark/.test(media) || DARK_ROOT.test(selector.trim()))
        night.set(d.prop, d.value)
      else if (!media) light.set(d.prop, d.value)
    })
  const tokens = dark ? new Map([...light, ...night]) : light
  function resolve(value) {
    let v = value
    for (let i = 0; i < MAX_DEPTH && v.includes('var('); i++) {
      const next = v.replace(
        /var\(\s*(--[\w-]+)\s*(?:,\s*([^()]+))?\)/g,
        (all, key, fallback) => tokens.get(key) ?? fallback ?? all,
      )
      if (v === next || next.length > MAX_LENGTH) break
      v = next
    }
    v = v.replace(LIGHT_DARK, (_, a, b) => (dark ? b : a).trim())
    for (let i = 0; i < MAX_DEPTH && v.includes('color-mix('); i++) v = v.replace(MIX, mix)
    return v.trim()
  }
  return { resolve, scoped }
}
