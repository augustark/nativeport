#!/usr/bin/env node
import { parseArgs } from 'node:util'
import pkg from './package.json' with { type: 'json' }
import { check, compare, convert, diff, preview, watch } from './src/run.js'

const SHARED = `
  --to TARGET      The kind of app to make. Remembered after the first run.
                     next    a Next.js website, from HTML pages
                     react   a React website on Vite, from HTML pages
                     expo    a phone app, from a JavaScript project (default)
  --snapshot       For HTML pages: convert the screen as its script drew it, and leave the script off.
  --helper NAME    Expo only. The function that builds elements, such as el. Found automatically.
  --samples FILE   Expo only. Sample data that fills the preview screens.
  --name NAME      App name. Defaults to the source package name or the app folder.`
const COMMANDS = {
  check: {
    usage: 'nativeport check SOURCE [REPORT.md]',
    what: 'Reads your web project and lists which modules need a browser. For JavaScript projects, not HTML pages.',
    when: 'Use it first, to see how much of the project can move to a phone.',
    options: '',
  },
  convert: {
    usage: 'nativeport convert SOURCE APP [--watch]',
    what: 'Turns a web project into an Expo app, or HTML pages into a React or Next app. Run it again to update that app.',
    when: 'Use it to start the app, and again whenever the web project changes. Files you edited are kept.',
    options: SHARED + '\n  --watch          Keep running and update the app each time you save the web project.',
  },
  diff: {
    usage: 'nativeport diff SOURCE APP',
    what: 'Lists the files the next convert would add, update or remove. Writes nothing.',
    when: 'Use it before convert, to see what would change and which of your edits conflict.',
    options: SHARED,
  },
  compare: {
    usage: 'nativeport compare SOURCE APP',
    what: 'Measures the original pages against the built React or Next app in Chrome and saves a report with screenshots.',
    when: 'Use it after convert, to find differences in layout, style and behavior. Run npm install in the app first.',
    options: '',
  },
  preview: {
    usage: 'nativeport preview SOURCE APP [--url ADDRESS]',
    what: 'Runs convert, opens the original site and the app side by side, and updates both as you save.',
    when: 'Use it to compare how they look and behave. Run npm install in the app first.',
    options: SHARED + '\n  --url ADDRESS    Your running site, when the source has no index.html.\n  --no-open        Print the address without opening a browser.',
  },
}
const overview = `NativePort ${pkg.version}
Converts a JavaScript web project into an Expo app, and HTML mockups into React or Next.

SOURCE  The folder with your web project or HTML mockups, or one HTML page. Never changed.
APP     The app folder to create or update. Any name, outside SOURCE.

Example: nativeport convert mockups my-app --to next
  mockups     your folder of HTML, CSS and JS
  my-app      the new app folder
  --to next   make a Next.js app. Or: --to react, --to expo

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
      to: { type: 'string' },
      snapshot: { type: 'boolean' },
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
    if (name === 'compare' && !(await compare(source, app)).isMatch) process.exitCode = 1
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
