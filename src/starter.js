import fs from 'node:fs'
import { importPath } from './layout.js'

const template = (name) => fs.readFileSync(new URL('./templates/app/' + name, import.meta.url), 'utf8')
const json = (value) => JSON.stringify(value, null, 2) + '\n'
const words = (name) => name.split(/[^a-zA-Z0-9]+/).filter(Boolean)
const capital = (word) => word[0].toUpperCase() + word.slice(1)
const title = (name) => words(name).map(capital).join(' ') || 'App'
const slugOf = (name) => words(name).join('-').toLowerCase() || 'app'

// Versions that ship together with Expo SDK 58.
const DEPENDENCIES = {
  expo: '~58.0.26',
  'expo-constants': '~58.0.16',
  'expo-font': '~58.0.12',
  'expo-linking': '~58.0.17',
  'expo-router': '~58.0.32',
  'expo-status-bar': '~58.0.5',
  'expo-system-ui': '~58.0.7',
  react: '19.3.0',
  'react-dom': '19.3.0',
  'react-native': '0.88.1',
  // Expo Router brings these three in. Without a pinned version, npm picks one that Android builds reject.
  'react-native-gesture-handler': '~3.3.0',
  'react-native-reanimated': '4.7.1',
  'react-native-worklets': '0.13.0',
  'react-native-safe-area-context': '~5.11.1',
  'react-native-screens': '~4.30.1',
  'react-native-svg': '15.16.0',
  'react-native-web': '~0.21.4',
}

function previewRoute(name, modules) {
  const alias = (i) => (modules.length === 1 ? 'views' : 'views' + (i + 1))
  const sections = modules.map(({ views }, i) => {
    const [{ id }] = views
    const needs = Object.fromEntries(
      views.map((v) => [v.name, [...v.inputs, ...v.required]]).filter(([, n]) => n.length),
    )
    return `<Preview source=${JSON.stringify(id.split('#')[0])} views={${alias(i)}} needs={${JSON.stringify(needs)}} />`
  })
  const imports = modules.map(
    ({ place }, i) => `import * as ${alias(i)} from '${importPath('src/app/x.tsx', place.views)}';`,
  )
  return `import { Preview, PreviewPage } from '@/components/preview';
${imports.join('\n')}

export default function ${words(name).map(capital).join('').replace(/^\d/, 'Page$&')}Route() {
  return <PreviewPage title=${JSON.stringify(title(name))}>${sections.join('\n')}</PreviewPage>;
}
`
}

export function starterFiles({ name, places, views, fonts, hasTests }, samples) {
  const slug = slugOf(name)
  const modules = [...places.values()]
    .filter((place) => place.views)
    .map((place) => ({ place, views: views.filter((v) => v.file === place.views) }))
  const screens = modules.filter(({ place }) => place.isScreen)
  const shared = modules.filter(({ place }) => !place.isScreen)
  const files = {}
  const routes = screens.map(({ place, views: own }) => {
    files[`src/app/${place.name}.tsx`] = previewRoute(place.name, [{ place, views: own }])
    return { path: '/' + place.name, title: title(place.name) }
  })
  if (shared.length) {
    files['src/app/components.tsx'] = previewRoute('components', shared)
    routes.push({ path: '/components', title: 'Components' })
  }
  const identifier = 'com.example.' + slug.replaceAll('-', '').replace(/^\d/, 'app$&')
  return {
    ...files,
    'src/app/_layout.tsx': template('_layout.tsx'),
    'src/app/index.tsx': template('index.tsx').replace('APP_TITLE', () => title(name)),
    'src/components/preview.tsx': template('preview.tsx'),
    'src/routes.ts': `export const routes: { path: string; title: string }[] = ${JSON.stringify(routes)};\n`,
    'src/fonts.ts': `const fonts: Record<string, number> = {${fonts
      .map((f) => `${JSON.stringify(f.family)}: require(${JSON.stringify('../assets/fonts/' + f.file)}),`)
      .join('\n')}};\n\nexport default fonts;\n`,
    'src/samples.ts': samples ?? template('samples.ts'),
    'package.json': json({
      name: slug,
      version: '1.0.0',
      private: true,
      main: 'expo-router/entry',
      scripts: {
        start: 'expo start',
        android: 'expo run:android',
        ios: 'expo run:ios',
        web: 'expo start --web',
        typecheck: 'tsc --noEmit',
        ...(hasTests ? { test: 'node --test "tests/**/*.test.*"' } : {}),
        bundle: 'expo export --platform all',
      },
      dependencies: DEPENDENCIES,
      devDependencies: { '@types/react': '~19.3.0', typescript: '~6.0.3' },
    }),
    'app.json': json({
      expo: {
        name: title(name),
        slug,
        version: '1.0.0',
        orientation: 'default',
        userInterfaceStyle: 'automatic',
        scheme: slug,
        ios: { supportsTablet: true, bundleIdentifier: identifier },
        android: { package: identifier },
        plugins: ['expo-router', 'expo-font'],
      },
    }),
    'tsconfig.json': json({
      extends: 'expo/tsconfig.base',
      compilerOptions: { strict: true, allowImportingTsExtensions: true, paths: { '@/*': ['./src/*'] } },
      // Expo rewrites any other list when it starts.
      include: ['**/*.ts', '**/*.tsx'],
    }),
    '.gitignore': 'node_modules/\n.expo/\ndist/\nexpo-env.d.ts\n/android\n/ios\n*.log\n.env*.local\n',
    'README.md': template('README.md').replaceAll('APP_TITLE', () => title(name)),
  }
}
