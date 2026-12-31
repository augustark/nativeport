import * as jsxRuntime from 'react/jsx-runtime'
import React, { act } from 'react'
import { create } from 'react-test-renderer'
import { transformSync } from '@babel/core'
import jsx from '@babel/plugin-transform-react-jsx'
import commonjs from '@babel/plugin-transform-modules-commonjs'
import fs from 'node:fs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

// Only run trusted fixtures. Native controls are host strings in the test renderer.
export function loadDraft(
  code,
  styles = {},
  runtime = fs.readFileSync(new URL('../src/templates/runtime.js', import.meta.url), 'utf8'),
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
    },
    './styles.js': styles,
  }
  function load(text) {
    const { code } = transformSync(text, {
      babelrc: false,
      configFile: false,
      plugins: [[jsx, { runtime: 'automatic' }], commonjs],
    })
    const exports = {}
    new Function('exports', 'require', code)(exports, (id) => {
      if (id.endsWith('/styles.js')) return styles
      if (id.endsWith('/runtime.js')) return modules.runtime
      if (!Object.hasOwn(modules, id)) throw Error('Unexpected dependency ' + id)
      return modules[id]
    })
    return exports
  }
  modules.runtime = load(runtime)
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
    fire: (type, event, value) =>
      act(() => {
        renderer.root.findByType(type).props[event](value)
      }),
    close: () => act(() => renderer.unmount()),
  }
}
