export function tokensFor(roots, dark) {
  const tokens = new Map()
  for (const root of roots)
    for (const rule of root.nodes) {
      if (rule.selector !== ':root') continue
      for (const d of rule.nodes) if (d.prop?.startsWith('--')) tokens.set(d.prop, d.value)
    }
  return (value) => {
    let v = value
    for (let i = 0; i < 12 && v.includes('var('); i++) {
      const next = v.replace(
        /var\(\s*(--[\w-]+)\s*(?:,\s*([^()]+))?\)/g,
        (all, key, fallback) => tokens.get(key) ?? fallback ?? all,
      )
      if (v === next || next.length > 8192) break
      v = next
    }
    v = v.replace(/light-dark\(([^(),]+),\s*([^(),]+)\)/g, (_, a, b) => (dark ? b : a).trim())
    return v.replace(
      /color-mix\(in srgb,\s*#([0-9a-f]{6})\s+(\d+)%,\s*#([0-9a-f]{6})\)/gi,
      (_, a, w, b) => {
        const blend = (i) =>
          Math.round(
            (parseInt(a.slice(i, i + 2), 16) * w + parseInt(b.slice(i, i + 2), 16) * (100 - w)) /
              100,
          )
        return '#' + [0, 2, 4].map((i) => blend(i).toString(16).padStart(2, '0')).join('')
      },
    )
  }
}
export function font(v) {
  const match =
    /^(?:(bold|normal|[1-9]00)\s+)?([.\d]+)(rem|px)(?:\s*\/\s*([.\d]+)(rem|px)?)?\s+([^,]+)/.exec(v)
  if (!match) return
  const [, fontWeight = 'normal', size, u, height, unit, family] = match
  const fontSize = Number(size) * (u === 'rem' ? 16 : 1)
  const style = { fontWeight, fontSize, fontFamily: family.trim().replace(/["']/g, '') }
  if (height)
    style.lineHeight = Number(height) * (unit === 'rem' ? 16 : unit === 'px' ? 1 : fontSize)
  return style
}
