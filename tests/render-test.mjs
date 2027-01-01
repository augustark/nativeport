import * as jsxRuntime from 'react/jsx-runtime'
import React, { act } from 'react'
import { create } from 'react-test-renderer'
import { transformSync } from '@babel/core'
import jsx from '@babel/plugin-transform-react-jsx'
import commonjs from '@babel/plugin-transform-modules-commonjs'
import fs from 'node:fs'
import { stylesheets, styleModule } from '../src/styles.js'

const template = (name) => fs.readFileSync(new URL('../src/templates/dom/' + name, import.meta.url), 'utf8')

globalThis.IS_REACT_ACT_ENVIRONMENT = true

// Only run trusted fixtures. Native controls are host strings in the test renderer.
export function loadDraft(
  code,
  css = '',
  { runtime = template('index.js'), width = 390, scheme = 'light' } = {},
) {
  const modules = {
    'react/jsx-runtime': jsxRuntime,
    react: React,
    'react-native': {
      View: 'View',
      Pressable: 'Pressable',
      Text: 'Text',
      TextInput: 'TextInput',
      Modal: 'Modal',
      Switch: 'Switch',
      Image: 'Image',
      ScrollView: 'ScrollView',
      Linking: { openURL() {} },
      Dimensions: { get: () => ({ width, height: 800 }) },
      useWindowDimensions: () => ({ width, height: 800 }),
      useColorScheme: () => scheme,
      Appearance: { getColorScheme: () => scheme },
      StyleSheet: { create: (sheet) => sheet },
    },
    'react-native-svg': new Proxy({}, { get: (_, name) => String(name) }),
  }
  function load(text) {
    const { code } = transformSync(text, {
      babelrc: false,
      configFile: false,
      plugins: [[jsx, { runtime: 'automatic' }], commonjs],
    })
    const exports = {}
    new Function('exports', 'require', code)(exports, (id) => {
      const local = /\/(styles|css|runtime)\.js$/.exec(id)?.[1]
      if (local) return modules[local]
      if (!Object.hasOwn(modules, id)) throw Error('Unexpected dependency ' + id)
      return modules[id]
    })
    return exports
  }
  const sources = { 'test.css': css }
  modules.css = load(template('css.js'))
  modules.styles = load(styleModule(stylesheets(sources), stylesheets(sources, true)))
  modules.runtime = load(runtime)
  load(template('svg.js'))
  return load(code)
}
export function mount(component, props = {}) {
  let renderer
  act(() => {
    renderer = create(React.createElement(component, props))
  })
  return {
    json: () => JSON.stringify(renderer.toJSON()),
    update: (next) =>
      act(() => {
        renderer.update(React.createElement(component, next))
      }),
    tree: () => renderer.toJSON(),
    find: (type) => renderer.root.findAllByType(type),
    fire: (type, event, value) =>
      act(() => {
        renderer.root.findByType(type).props[event](value)
      }),
    close: () => act(() => renderer.unmount()),
  }
}
