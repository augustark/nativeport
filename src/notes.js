const list = (rows) => (rows.length ? rows : ['None'])
const line = ({ file, line: at, reason }) =>
  `- ${file}:${at} ${reason.replace(/\s+/g, ' ').slice(0, 160)}`

// Writes docs/conversion.md: what still needs a person, with source locations.
export function conversionNotes({ report, css, views, places, summary, helper }) {
  const rows = Object.entries(report.files)
  const from = (key) =>
    rows.flatMap(([file, row]) => (row.elements?.[key] ?? []).map((item) => ({ file, ...item })))
  const waiting = views.filter((v) => v.required.length)
  const blocked = rows.filter(([file, row]) => !row.test && !row.candidate && !places.get(file)?.folder)
  return [
    '# Conversion notes',
    '',
    `Element helper: ${helper ? '`' + helper + '`' : 'none found, so only plain logic was converted'}`,
    '',
    '| Result | Count |',
    '| --- | ---: |',
    `| Screens | ${summary.screens} |`,
    `| Views | ${summary.views} |`,
    `| Smaller pieces | ${summary.pieces} |`,
    `| Logic modules copied to \`src/utils\` | ${summary.utils} |`,
    '',
    'These checks read the source only. Try each screen before you ship it.',
    '',
    '## Helpers to supply',
    '',
    'These views use code that depends on the browser. Pass a replacement in the `dependencies` prop.',
    '',
    ...(waiting.length
      ? ['| View | File | Supply |', '| --- | --- | --- |']
      : ['None']),
    ...waiting.map((v) => `| ${v.name} | ${v.file} | ${v.required.join(', ')} |`),
    '',
    '## Behavior to finish by hand',
    '',
    ...list([...from('losses'), ...from('skipped')].map(line)),
    '',
    '## Views not converted',
    '',
    ...list(from('factorySkips').map(line)),
    '',
    '## Styles not converted',
    '',
    ...list(css.skipped.map(line)),
    '',
    '## Modules that need a native replacement',
    '',
    ...list(
      blocked.map(([file, row]) => {
        const reasons = [...new Set(row.issues.map((i) => i.reason))]
        return `- ${file} ${reasons.join(', ') || 'depends on ' + row.blockedBy.join(', ')}`
      }),
    ),
    '',
  ].join('\n')
}
