import path from 'node:path'

const { posix } = path
const SCREEN_NAME = /[-_]?(page|screen|view)$/i
const SCREEN_FOLDERS = /^(pages|screens|views|routes)$/i
const TARGET_FOLDERS = /^(pages|screens|views|routes|components|utils)$/i
const RESERVED = ['src/components/preview', 'src/screens/index', 'src/screens/components', 'src/screens/_layout']

function commonFolder(files) {
  const folders = files.map((file) => posix.dirname(file).split('/'))
  const shared = []
  for (const [i, part] of (folders[0] ?? []).entries()) {
    if (part === '.' || !folders.every((f) => f[i] === part)) break
    shared.push(part)
  }
  return shared.join('/')
}

// Decides where every source module lives in the Expo project.
export function layoutFor(files) {
  const modules = Object.keys(files).filter((file) => !files[file].test)
  const base = commonFolder(modules)
  const imported = new Set(modules.flatMap((file) => files[file].imports))
  const taken = new Set(RESERVED.map((name) => name.toLowerCase()))
  const claim = (...names) => {
    let name = names.find((n) => !taken.has(n.toLowerCase()))
    for (let i = 2; !name; i++) if (!taken.has((names[0] + '-' + i).toLowerCase())) name = names[0] + '-' + i
    taken.add(name.toLowerCase())
    return name
  }
  const places = new Map()
  for (const file of modules) {
    const row = files[file]
    const parts = posix.relative(base || '.', file).split('/')
    let stem = parts.pop().replace(/\.\w+$/, '')
    const isScreen =
      SCREEN_NAME.test(stem) || parts.some((p) => SCREEN_FOLDERS.test(p)) || !imported.has(file)
    const folders = TARGET_FOLDERS.test(parts[0] ?? '') ? parts.slice(1) : parts
    if (stem === 'index') stem = folders.pop() ?? 'home'
    const inFolder = (top, name) => posix.join('src', top, ...folders, name)
    const { factories = [], converted = [], replacements = [] } = row.elements ?? {}
    const hasPieces = converted.length + replacements.length > 0
    if (row.candidate || (!factories.length && !hasPieces)) {
      places.set(file, { helpers: claim(inFolder('utils', stem)) + '.ts' })
      continue
    }
    const top = isScreen ? 'screens' : 'components'
    const short = stem.replace(SCREEN_NAME, '') || stem
    const folder = claim(inFolder(top, short), inFolder(top, stem))
    places.set(file, {
      folder,
      isScreen,
      name: folder.split('/').slice(2).join('/'),
      views: factories.length ? folder + '/index.tsx' : undefined,
      pieces: hasPieces ? folder + (factories.length ? '/pieces.tsx' : '/index.tsx') : undefined,
      helpers: folder + '/helpers.ts',
    })
  }
  const testBase = commonFolder(Object.keys(files).filter((file) => files[file].test))
  const testPlace = (file) => 'tests/' + posix.relative(testBase || '.', file)
  return { places, testPlace }
}

// Plain logic keeps .ts extensions so that Node can run it without a bundler.
export function importPath(from, to) {
  const isRunnable = /^(src\/utils|tests)\//.test(from) && to.startsWith('src/utils/')
  const relative = posix.relative(posix.dirname(from), to)
  const dotted = relative.startsWith('.') ? relative : './' + relative
  if (isRunnable) return dotted
  const bare = (p) => p.replace(/\.tsx?$/, '').replace(/\/index$/, '')
  return posix.dirname(from) === posix.dirname(to) ? bare(dotted) : bare(to.replace(/^src\//, '@/'))
}
