import fs from 'node:fs'
import path from 'node:path'
import traverse from '@babel/traverse'
import { parse } from '@babel/parser'

const dependencies = {
  expo: '58.0.26',
  react: '19.3.0',
  'react-native': '0.88.1',
  'react-native-svg': '15.16.0',
  'react-native-safe-area-context': '5.11.1',
  'expo-system-ui': '58.0.7',
}

export function exportExpo(source, dest, entry) {
  const root = fs.realpathSync(source)
  const main = fs.realpathSync(entry ?? path.join(import.meta.dirname, '../examples/anemoly/viewer/App.jsx'))
  const base = path.dirname(main)
  const files = new Map()
  function visit(file, dir, prefix) {
    const rel = path.relative(dir, fs.realpathSync(file))
    if (rel.startsWith('..' + path.sep) || path.isAbsolute(rel))
      throw Error('Import outside project: ' + file)
    const target = prefix + rel.replaceAll('\\', '/')
    if (files.has(target)) return
    if (!/\.(js|jsx|mjs)$/.test(target)) throw Error('Expected a JS or JSX module: ' + target)
    files.set(target, '')
    let code = fs.readFileSync(file, 'utf8')
    const ast = parse(code, { sourceType: 'module', plugins: ['jsx'] })
    traverse.default(ast, {
      CallExpression({ node }) {
        if (node.callee.type === 'Import' || node.callee.name === 'require')
          throw Error('Use static imports in ' + target)
      },
    })
    for (const node of ast.program.body.reverse()) {
      if (!node.source) continue
      const { value, start, end } = node.source
      if (value.startsWith('native-output/')) {
        const name = value.slice('native-output/'.length)
        visit(path.resolve(root, name), root, 'generated/')
        let spec = path.posix.relative(path.posix.dirname(target), 'generated/' + name)
        if (!spec.startsWith('.')) spec = './' + spec
        code = code.slice(0, start) + JSON.stringify(spec) + code.slice(end)
      } else if (value.startsWith('.')) {
        visit(path.resolve(path.dirname(file), value), dir, prefix)
      } else if (!Object.hasOwn(dependencies, value))
        throw Error('Unsupported Expo dependency: ' + value)
    }
    files.set(target, code)
  }
  visit(main, base, 'src/')
  const name = 'nativeport-preview'
  const json = (obj) => JSON.stringify(obj, null, 2) + '\n'
  files.set(
    'package.json',
    json({
      name,
      version: '1.0.0',
      private: true,
      main: 'index.js',
      scripts: {
        start: 'expo start',
        android: 'expo start --android',
        ios: 'expo start --ios',
        bundle: 'expo export --platform all',
      },
      dependencies,
    }),
  )
  files.set(
    'app.json',
    json({
      expo: {
        name: 'NativePort Preview',
        slug: name,
        version: '1.0.0',
        userInterfaceStyle: 'automatic',
        platforms: ['android', 'ios'],
      },
    }),
  )
  files.set(
    'index.js',
    "import { registerRootComponent } from 'expo'\nimport App from " +
      JSON.stringify('./src/' + path.basename(main)) +
      '\nregisterRootComponent(App)\n',
  )
  files.set('.gitignore', 'node_modules/\n.expo/\ndist/\n')
  files.set(
    'README.md',
    '# NativePort Preview\n\nRun npm install then npm start. Run npm run bundle to verify both mobile bundles.\n' +
      (entry
        ? ''
        : '\nWeight uses temporary sample readings. History, Patterns and editing use preview helpers. Findings and persistent storage are disabled.\n'),
  )
  fs.mkdirSync(dest)
  for (const [name, data] of files) {
    const file = path.join(dest, name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, data, { flag: 'wx' })
  }
  return files.size
}
