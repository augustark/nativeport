export function comparePixels(web, draft, width, tolerance = 24) {
  if (
    !width ||
    !web.length ||
    web.length !== draft.length ||
    web.length % (4 * width)
  )
    throw Error('Invalid comparison dimensions')
  const bands = []
  let changed = 0
  for (let i = 0; i < web.length; i += 4) {
    const different = [0, 1, 2].some(
      (c) => Math.abs(web[i + c] - draft[i + c]) > tolerance,
    )
    if (different) {
      changed++
      const band = Math.floor(i / (4 * width * 80))
      bands[band] = (bands[band] || 0) + 1
      draft.set([255, 25, 92], i)
    } else {
      const gray = 185 + web[i + 1] * 0.26
      draft.set([gray, gray, gray], i)
    }
  }
  const height = web.length / (4 * width)
  const top = changed
    ? bands.indexOf(Math.max(...Array.from(bands, (n) => n || 0))) * 80
    : null
  return {
    changed,
    height,
    percent: +((100 * changed) / (width * height)).toFixed(3),
    top,
  }
}
