#!/usr/bin/env node
import pkg from './package.json' with { type: 'json' }
import { run } from './src/run.js'

if (['--version', '-v'].includes(process.argv[2])) {
  console.log(pkg.version)
} else if (process.argv.length === 2 || ['--help', '-h'].includes(process.argv[2])) {
  console.log(`NativePort

nativeport analyze SOURCE NEW_OUTPUT
nativeport convert SOURCE NEW_OUTPUT [HELPER]
nativeport batch SOURCE NEW_OUTPUT HELPER [SAMPLES]
nativeport expo CONVERSION NEW_OUTPUT [ENTRY]

Use a new output directory outside the source tree.
Run npm run demo in the NativePort checkout for a complete example.`)
} else {
  await run(process.argv.slice(2))
}
