# NativePort

Converts a JavaScript web project into an Expo app with TypeScript file names and Expo Router, and [HTML mockups into a React or Next app](#html-mockups-to-react-or-next). Run it again when the web project changes and it updates the same app, keeping the files you edited. Everything runs on your computer, with no AI model or API key.

[Quick start](#quick-start) · [Commands](#commands) · [What you get](#what-you-get) · [HTML mockups](#html-mockups-to-react-or-next) · [Updating](#updating-an-app) · [Documentation site](docs/index.html)

## Quick start

You need Node.js 22.18 or later. Install NativePort once, from this folder:

```sh
npm ci
npm link
```

Then, from any folder, convert your web project into a new app folder:

```sh
nativeport convert my-web my-app
cd my-app
npm install
npm start
```

One command converts the whole project. You don't convert files one by one.

For HTML mockups, say which kind of app you want:

```sh
nativeport convert mockups my-app --to next
cd my-app
npm install
npm run dev
```

### Read a command

```text
nativeport convert mockups my-app --to next
           │       │       │      │    │
           │       │       │      │    └ the kind of app: next, react or expo
           │       │       │      └ "make this kind of app"
           │       │       └ the folder to create
           │       └ the folder that has your HTML files
           └ what to do
```

| Part | What it means | What to type |
| --- | --- | --- |
| `mockups` | **Your source.** The folder with your HTML, CSS and JS. It is only read, never changed | The name or path of your own folder, such as `designs` or `"E:\My work\designs"`. One page also works, such as `designs/home.html` |
| `my-app` | **The new app.** NativePort creates this folder and writes the React code there. Later runs update it | Any name you like. Use a new or empty folder outside the source folder |
| `--to` | **The kind of app to make.** The next word is your choice. You only need it the first time, because the app remembers it | `--to`, then one of the three words below |
| `next` | **Your choice for `--to`:** a Next.js app | `next`, `react` or `expo` |

`mockups` and `my-app` are example names, not keywords. Put quotes around a path that has spaces.

| Choice | You get | Works with | Start it with |
| --- | --- | --- | --- |
| `--to next` | A Next.js website, with a route for each page | HTML pages | `npm run dev` |
| `--to react` | A React website that runs on Vite | HTML pages | `npm run dev` |
| `--to expo` | A phone app for Android and iOS, with Expo. This is the default | JavaScript projects that build elements with a [helper](#what-converts). Not HTML pages yet | `npm start` |

To switch to another kind later, convert into a new folder.

To try it on the included example, run `npm run demo` here and open the app in `output/`.

`npm link` points the `nativeport` command at this folder, so keep the folder in place. Remove the command with `npm unlink -g nativeport`. Without it, use `node cli.js` from this folder instead of `nativeport`.

## Commands

`SOURCE` is your web project or `mockups` folder, or one HTML page. `APP` is the app folder to create or update, such as `my-app`. Only `convert` and `preview` write to the app.

| Command | What it is | What it is for |
| --- | --- | --- |
| `nativeport check SOURCE` | A report on your web project | See how many modules already work without a browser, before you convert. For JavaScript projects, not HTML pages |
| `nativeport convert SOURCE APP` | The converter | Create the app, and update it after the web project changes |
| `nativeport diff SOURCE APP` | A dry run of `convert` | See which files would be added, updated or removed, and which of your edits conflict |
| `nativeport preview SOURCE APP` | The original site and the app, side by side | Compare how they look and behave while you work |
| `nativeport compare SOURCE APP` | A measured check in Chrome, for React and Next apps | Find differences in layout, style and behavior, with screenshots |

A typical project uses them in that order:

```sh
nativeport check my-web check.md          # optional: save the full list
nativeport convert my-web my-app          # create the app
cd my-app                                 # needed once, before preview
npm install
cd ..
nativeport preview my-web my-app          # compare, and update on every save
nativeport diff my-web my-app             # later: what would change?
nativeport convert my-web my-app          # apply it
```

### Options

| Option | Works with | Use it to |
| --- | --- | --- |
| `--to TARGET` | convert, diff, preview | Choose the [kind of app](#read-a-command): `next`, `react` or `expo`. HTML pages need `next` or `react` |
| `--snapshot` | convert, diff, preview | Convert an HTML page as its script drew it, without running the script |
| `--helper NAME` | convert, diff, preview | Expo only. Name the function that builds elements, if NativePort can't tell which one it is |
| `--samples FILE` | convert, diff, preview | Expo only. Fill the preview screens with [sample data](#sample-data) |
| `--name NAME` | convert, diff, preview | Set the app name |
| `--watch` | convert | Keep running and update the app on every save, without opening a preview |
| `--url ADDRESS` | preview | Show a site you already run, when the source has no `index.html` |
| `--no-open` | preview | Print the address without opening a browser |

`nativeport COMMAND --help` explains one command. The target, snapshot, helper and name are remembered after the first run.

### If you used an earlier version

| Before | Now |
| --- | --- |
| `batch` | `convert`. The old name still works. |
| `analyze` | `check`. The old name still works. It no longer creates a folder. |
| `expo` | Removed. `convert` creates the complete app. |
| A new output folder for each run | One app folder, updated in place |

An output folder from an earlier version can't be updated. Convert into a new folder.

## What you get

```text
my-app/
  src/
    app/          Routes. Each file is one screen address.
    screens/      Converted screens, one folder each
    components/   Interface parts that several screens share
    utils/        Plain logic, copied with its imports updated
    dom/          Lets converted views keep calls such as append and classList
    theme.ts      Styles from your CSS
    samples.ts    Sample data for the preview screens
  assets/fonts/   Local TTF and OTF fonts
  tests/          Your tests that only need the converted logic
  docs/
    conversion.md     What still needs work by hand, with file and line
    conversion.json   What NativePort wrote, so it can update safely
```

Inside a screen folder, `index.tsx` has the views, `pieces.tsx` the smaller parts and `helpers.ts` the functions they use. Imports use `@/`, which points to `src/`.

A module becomes a screen when its name ends in `page`, `screen` or `view`, it sits in a folder such as `pages`, or no other module imports it.

Converted files start with `// @ts-nocheck` because the web source has no types. Remove that line from a file once you type it.

**The first version of each route is a preview.** It lists the views in that module so you can check them. To finish a screen, open its route in `src/app` and replace the preview with the view and your real data.

## HTML mockups to React or Next

```sh
nativeport convert mockups my-app --to next             # every page in the folder
nativeport convert mockups/home.html my-app --to react  # one page, as a Vite app
cd my-app
npm install                                             # needed once
cd ..
nativeport preview mockups my-app                       # side by side, updated on every save
nativeport compare mockups my-app                       # measured report with screenshots
```

To try it, use `examples/html` as the source.

| In the mockup | In the app |
| --- | --- |
| HTML | React components in `page.tsx`, split at headers, sections, forms and dialogs. Repeated items become a list. Parts that pages share go to `src/components` |
| CSS | The same files in `src/styles`, unchanged and in the same order |
| Classic scripts | One `behavior.js` for each page. It runs after React draws the page, and its page listeners and timers stop with it |
| Module scripts | Copied to `src/scripts` with their local imports |
| Images and other files the pages mention | `public` |

**Two ways to handle the script.** By default the original script runs, so the page looks and works as before. If the script draws most of the screen, the JSX is short, because the markup is still in the script. With `--snapshot`, you get the drawn screen as JSX instead, and `behavior.js` is there to read but does not run. Use that when you or an AI will write the behavior in React.

`docs/conversion.md` lists each event and each function that changes the page, with its file and line. Use it to check or rewrite the behavior without reading the whole mockup.

**What `compare` does.** It builds the app, then opens both versions in Chrome at 390, 768 and 1280 px, in light and dark. It compares every element's position, text and style, then presses up to 40 controls in both. The clock, random numbers and animations are fixed, so the results repeat. It needs Google Chrome, and saves `compare-report/index.html` in the app.

Good to know:

- Apps target current browsers (Chrome 123, Firefox 128, Safari 17.5). Older targets rewrite `light-dark()`, which breaks a theme set on part of a page. Change `cssTarget` in `vite.config.ts` or `browserslist` in `package.json` if you need them.
- Next adds an empty hidden `div` at the start of the body, so `body > :first-child` matches that instead.
- Reload the page after you edit `behavior.js`. A hot update runs the script a second time on the same page.
- A script that several pages use is copied into each page's `behavior.js`.
- Scripts from other sites, `document.write` and import maps are listed, not converted.

## Updating an app

Run `convert` again. For each file:

| The file in your app | What happens |
| --- | --- |
| Unchanged since the last run | Updated |
| Edited by you, and its new conversion is the same as before | Kept |
| Edited by you, and its new conversion is different | Kept and listed as a conflict |
| A starting file you edited, such as a route, `package.json` or `samples.ts` | Kept |
| A starting file you deleted or moved | Not created again |
| Created by you | Never touched |

To take the new version of a conflicting file, delete yours and run `convert` again. If a source file has a syntax error, NativePort names it and leaves the app unchanged.

Commit the app to Git before a large update, so you can review the result there too.

## Sample data

Many views need data before they can draw. Until then the preview says what is missing, such as "Needs entries. Add them in src/samples.ts."

Edit `src/samples.ts` in the app, or keep a file elsewhere and pass it with `--samples`. Each key is the source file and view name, as listed in `docs/conversion.json`:

```ts
import type { Sample } from '@/components/preview';

const samples: Record<string, Sample> = {
  'home.js#HomeWelcome': { showArgs: ['Ada'] },
};
```

- `args` are the inputs of the original function.
- `showArgs` are the inputs of its `show` method.
- `dependencies` replaces helpers that need a browser.

These are also the props of every converted view. Keep the same object between renders until the data changes, because a new one rebuilds the view and resets its state.

## What converts

NativePort is for JavaScript that builds its interface through a helper called like `el(tag, props, ...children)`. The helper can have any name. React, Vue and TypeScript projects are not converted. Plain HTML pages convert [to React or Next](#html-mockups-to-react-or-next), not yet to Expo.

| In the web project | In the app |
| --- | --- |
| Logic that doesn't use the browser | The same code in `src/utils`, even when other parts of the module need a browser |
| Functions that build elements | React Native components |
| `append`, `replaceChildren`, `classList`, `dataset`, `value`, `closest`, `querySelector` and similar | The same calls, redrawing the native view |
| Click, input, change, submit, close, toggle, focus and Enter handlers | Native events with bubbling and `event.target` |
| `select`, checkbox, radio, `details`, `dialog`, lists, tables, images | Native controls |
| Stylesheets | The same rules, with inheritance, light and dark themes and width queries |
| Links such as `#/weight` or `weight.html` | Navigation to the screen with that name |
| TTF and OTF fonts, SVG helpers | Loaded fonts, and drawings with `react-native-svg` |

These need work by hand, and `docs/conversion.md` lists the ones it finds:

- Pseudo-elements, hover and focus styles, transitions, keyframes, gradients, and `calc()` that mixes percentages with lengths.
- Pointer and touch gestures, file, range and color inputs, canvas and video. Date and time inputs become text fields.
- Browser services such as `localStorage`, `indexedDB`, `location` and `document`, and helpers that use them.
- WOFF and WOFF2 fonts. Supply TTF or OTF.

A clean conversion doesn't prove that a screen looks or works the same. Compare each one in `preview`, then try it on a phone.

Only convert projects and sample files you trust. The app contains their code and runs it.

## Development

| Path | Purpose |
| --- | --- |
| `cli.js` | Commands, options and help |
| `src/run.js` | What each command does |
| `src/project.js` | Builds the whole app in memory |
| `src/analyze.js`, `helper.js`, `layout.js` | Read the source, find the helper, decide where files go |
| `src/components.js`, `link.js`, `styles.js` | Convert views, connect their helpers, convert CSS |
| `src/update.js` | Compares with the app on disk and protects edits |
| `src/preview.js` | The side-by-side page, and starting the apps |
| `src/web-project.js`, `web-notes.js` | Builds a React or Next app from HTML pages |
| `src/html.js`, `jsx.js`, `behavior.js` | Read a page, write its components, turn its scripts into a module |
| `src/compare.js`, `browser.js` | Measure both versions in Chrome |
| `src/templates/` | Files copied into apps |
| `examples/` | The demo, and the sample app for the browser comparison |

Run `npm test` after changes. `npm run test:parity` compares the sample app with its conversion in Chrome.

### Publish the docs

The site in `docs/` needs no build. On GitHub, open **Settings → Pages → Deploy from a branch** and choose **main** and **/docs**. See [GitHub's guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).
