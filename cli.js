import { run } from './src/run.js'

if (['--help', '-h'].includes(process.argv[2])) {
  console.log(`NativePort

node cli.js analyze SOURCE NEW_OUTPUT
node cli.js convert SOURCE NEW_OUTPUT [HELPER]
node cli.js batch SOURCE NEW_OUTPUT HELPER [SAMPLES]
node cli.js expo CONVERSION NEW_OUTPUT [ENTRY]

Use a new output directory outside the source tree.
Run npm run demo for a complete example.`)
} else {
  await run(process.argv.slice(2))
}
