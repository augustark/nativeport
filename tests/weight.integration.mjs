import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { exportExpo } from '../src/expo.js'
test('Weight Expo export is self-contained', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativeport-weight-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const out = path.join(root, 'export')
  exportExpo('phase-6', out)
  const read = (file) => fs.readFileSync(path.join(out, file), 'utf8')
  assert.match(read('src/App.jsx'), /WeightOverview/)
  assert.doesNotMatch(read('src/Weight.jsx'), /window\.|parent\.postMessage|native-output/)
  assert.deepEqual(JSON.parse(read('app.json')).expo.platforms, ['android', 'ios'])
})
