#!/usr/bin/env node
import { parseArgs } from 'node:util'
import pkg from './package.json' with { type: 'json' }
import { check, convert, diff, preview, watch } from './src/run.js'

const SHARED = `
  --helper NAME    The function that builds elements, such as el. Found automatically.
  --samples FILE   Sample data that fills the preview screens.
  --name NAME      App name. Defaults to the source package name or the app folder.`
const COMMANDS = {
  check: {
    usage: 'nativeport check SOURCE [REPORT.md]',
    what: 'Reads your web project and lists which modules need a browser. Changes nothing.',
    when: 'Use it first, to see how much of the project can move to a phone.',
    options: '',
  },
  convert: {
    usage: 'nativeport convert SOURCE APP [--watch]',
    what: 'Turns the whole web project into an Expo app. Run it again to update that app.',
    when: 'Use it to start the app, and again whenever the web project changes. Files you edited are kept.',
    options: SHARED + '\n  --watch          Keep running and update the app each time you save the web project.',
  },
  diff: {
    usage: 'nativeport diff SOURCE APP',
    what: 'Lists the files the next convert would add, update or remove. Writes nothing.',
    when: 'Use it before convert, to see what would change and which of your edits conflict.',
    options: SHARED,
  },
  preview: {
    usage: 'nativeport preview SOURCE APP [--url ADDRESS]',
    what: 'Runs convert, opens the original site and the app side by side, and updates both as you save.',
    when: 'Use it to compare how they look and behave. Run npm install in the app first.',
    options: SHARED + '\n  --url ADDRESS    Your running site, when the source has no index.html.\n  --no-open        Print the address without opening a browser.',
  },
}
const overview = `NativePort ${pkg.version}
Converts a JavaScript web project into an Expo app.

SOURCE is your web project. APP is the Expo app folder to create or update.

${Object.values(COMMANDS)
  .map((c) => `${c.usage}\n    ${c.what}\n    ${c.when}`)
  .join('\n\n')}

Run nativeport COMMAND --help for its options.`

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      helper: { type: 'string' },
      samples: { type: 'string' },
      name: { type: 'string' },
      url: { type: 'string' },
      watch: { type: 'boolean' },
      'no-open': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  })
  const [given, source, app, helper, samples] = positionals
  const name = { batch: 'convert', analyze: 'check' }[given] ?? given
  const command = Object.hasOwn(COMMANDS, name ?? '') && COMMANDS[name]
  if (values.version) console.log(pkg.version)
  else if (command && values.help)
    console.log([command.usage, '', command.what, command.when, command.options].join('\n'))
  else if (values.help || !given) console.log(overview)
  else if (given === 'expo') throw Error('The expo command is gone. convert now creates a complete Expo app')
  else if (!command) throw Error(`Unknown command ${given}. Run nativeport --help`)
  else if (!source || (name !== 'check' && !app)) throw Error('Usage: ' + command.usage)
  else {
    const options = { helper, samples, ...values }
    if (name === 'check') check(source, app)
    if (name === 'diff') await diff(source, app, options)
    if (name === 'convert') {
      await convert(source, app, options)
      if (values.watch) watch(source, app, options)
    }
    if (name === 'preview') {
      const session = await preview(source, app, options)
      process.once('SIGINT', () => {
        session.stop()
        process.exit()
      })
    }
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
