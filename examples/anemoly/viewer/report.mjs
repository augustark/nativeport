export function report(results) {
  const rows = results
    .map(
      (
        {
          name,
          state,
          width,
          theme,
          percent,
          changed,
          top,
          height,
          heights,
          files,
        },
        i,
      ) => {
        const title = {
          overview: 'Overview',
          historyView: 'History',
          patternsView: 'Patterns',
        }[name]
        const delta = heights[1] - heights[0]
        return `<details ${i === 0 ? 'open' : ''}><summary><strong>${percent}%</strong> ${title} &middot; ${state} &middot; ${width}px &middot; ${theme}</summary>
<p>${changed.toLocaleString('en-US')} pixels flagged. ${changed ? 'Check rows ' + top + ' to ' + Math.min(top + 79, height - 1) + ' first.' : 'Within tolerance.'} Draft height change ${delta > 0 ? '+' : ''}${delta}px.</p>
<section>${files.map((file, j) => `<a href="${file}">${['Original web', 'React Native Web', 'Differences'][j]}<img loading="lazy" alt="${title} ${state}" src="${file}"></a>`).join('')}</section></details>`
      },
    )
    .join('')
  return `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">
<title>NativePort | Weight comparison</title>
<style>body{max-width:1320px;margin:4vw auto;padding:0 3%;background:#f5f6f3;color:#20372d;font:16px/1.5 system-ui}b,strong,a{color:#994012}strong{display:inline-block;min-width:6em;font-variant-numeric:tabular-nums}details{padding:14px;margin:6px auto;background:white;border-radius:10px}summary{cursor:pointer}section{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}img{display:block;width:100%;margin-top:10px}p{max-width:80ch}@media(max-width:680px){section{grid-template-columns:1fr}}</style>
<b>NATIVEPORT / VISUAL REVIEW</b><h1>Weight &middot; ${results.length} comparisons</h1>
<p>Largest differences first. Pink marks pixels where any RGB channel differs by more than 24 out of 255. Open an image for actual size. Row numbers start at zero.</p>
<p>Sample date Dec 31, 2026. Viewer controls and heading excluded. History uses a flat list and Patterns uses a preview summary. Check grouping, spacing and typography before changing generated styles.</p>
${rows}`
}
