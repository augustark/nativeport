const where = ({ file, line }) => (line ? `${file}:${line}` : file)
const cell = (text) => String(text).replace(/\|/g, '\\|').replace(/\s+/g, ' ')

// Lists what each page's script does, so behavior can be checked or rewritten without reading the whole mockup.
export function webNotes(built, { isSnapshot, pageFile }) {
  const lines = [
    '# Conversion notes', '',
    isSnapshot
      ? 'The pages show the screen as its script first drew it. The script is in behavior.js beside each page, but it does not run.'
      : 'Each page runs its original script from behavior.js after React draws the page. Places below are in the source files.',
    '',
  ]
  for (const { page, notes, behavior, parts, modules } of built) {
    lines.push(`## ${page}`, '', `\`${pageFile(page)}/page.tsx\`, ${parts.components.length} parts`, '')
    if (notes.length) lines.push('### Check by hand', '', ...notes.map((n) => `- ${cell(n.text)} (${where(n)})`), '')
    if (modules.length) lines.push(`Module scripts: ${modules.join(', ')}`, '')
    if (behavior?.listeners.length)
      lines.push('### Events', '', '| Event | On | In | Place |', '| --- | --- | --- | --- |',
        ...behavior.listeners.map((l) => `| ${cell(l.type)} | \`${cell(l.target)}\` | ${l.in ?? 'top level'} | ${where(l)} |`), '')
    if (behavior?.drawing.length)
      lines.push('### Functions that change the page', '', '| Function | Looks up | Changes with | Place |', '| --- | --- | --- | --- |',
        ...behavior.drawing.map((d) => `| ${d.name} | ${d.touches.map((t) => `\`${cell(t)}\``).join(', ')} | ${d.how.join(', ')} | ${where(d)} |`), '')
  }
  return lines.join('\n')
}
