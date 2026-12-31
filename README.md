# NativePort

Turn JavaScript DOM helpers into reviewable React Native components and an Expo preview gallery. NativePort runs locally with Babel and PostCSS. Conversion requires no model or API key.

[Quick start](#quick-start) · [Commands](#commands) · [Output](#reading-the-output) · [Examples](examples/hello) · [Documentation site](docs/index.html)

## Quick start

Use Node.js 22.18 or later and npm. From the repository root, run

```sh
npm ci
npm test
npm run demo
```

Open `output/review.md`. The [demo](examples/hello/web/home.js) generates `HomeWelcome`, links `greeting` from another module, and supplies `Ada` through [sample props](examples/hello/samples.js). To see **Hello, Ada!** in Expo, run

```sh
cd output/expo
npm install
npm start
```

Use a compatible Expo client or development build. Android Studio is only needed if you choose its emulator or local Android tooling. The generated app pins Expo 58 and React Native 0.88.1.

**Each run needs a new output directory** outside the source tree. Its parent must exist. To repeat the demo, use `node cli.js batch examples/hello/web output-2 el examples/hello/samples.js`.

## Use the local checkout globally

After installing dependencies, run the following once in this repository.

```sh
npm link
nativeport --version
```

From any project directory, run `nativeport analyze . ../nativeport-audit`. The link uses the current checkout, so edits take effect immediately. Keep the folder and its dependencies in place. To remove the command, run `npm unlink -g nativeport`.

## Commands

Run `nativeport --help` for usage. Without a global link, use `node cli.js` from this repository in place of `nativeport`. Paths resolve from your working directory.

| Goal | Command |
| --- | --- |
| Inspect dependencies and browser APIs | `nativeport analyze ../web audit` |
| Extract reusable modules only | `nativeport convert ../web core-run` |
| Generate native drafts and linked views | `nativeport convert ../web converted el` |
| Build a gallery with sample inputs | `nativeport batch ../web gallery el samples.js` |
| Export your own Expo entry point | `nativeport expo converted mobile ./preview/App.jsx` |

Replace `el` with your helper name. It should follow `el(tag, props, ...children)`. NativePort matches calls by name. Omitting the batch samples file creates a gallery that identifies missing inputs. Without an entry file, `expo` exports a gallery of every converted view.

## What converts

| Input | Output |
| --- | --- |
| Static ES modules with portable dependencies | Unchanged source files under `core/` |
| Nested helper calls and synchronous views | Named React components backed by live nodes |
| `append`, `replaceChildren`, `classList`, `dataset`, `value`, `closest`, `querySelector` and similar | The same calls, redrawing the native view |
| Click, input, change, submit, close, toggle, focus and Enter handlers | Native events with bubbling and `event.target` |
| `select`, checkbox, radio, `details`, `dialog`, lists, tables, images | Native controls |
| Stylesheets | Rules matched in the app by selector, specificity and source order, with inheritance, themes and width queries |
| Local TTF and OTF fonts, SVG helpers | Loaded in the gallery, drawn with `react-native-svg` |

These need manual work and are listed in `review.md`

- Pseudo-elements, hover and focus styles, transitions and keyframes, gradients, and `calc()` that mixes percentages with lengths.
- Pointer and touch gestures, file, range and color inputs, canvas and video. Date and time inputs become text fields.
- Browser services such as `localStorage`, `indexedDB`, `location` and `document`, plus any helper that uses them.
- WOFF and WOFF2 fonts, which native apps cannot load. Supply TTF or OTF.

The source must be JavaScript that builds elements through a helper. React, Vue, TypeScript and plain HTML projects are not converted. A successful build does not establish visual or behavioral equivalence.

## Reading the output

1. Check `review.md`. **Functionality to finish by hand** and **Styles not converted** list each loss with its file and line.
2. Find the generated component in `screens/`. Keep `bindings/`, `core/` and `drafts/` with it.
3. Look up `files[file].elements.factories` in `report.json`. Supply the listed `required` values via `dependencies`.
4. For batch runs, use `batch.json` to match source locations to gallery entries. Start the project in `expo/` and inspect the results.

A batch sample file exports an object keyed by `source/path.js#ExportName`. Use the exact ID from `batch.json`.

```js
export default {
  'home.js#HomeWelcome': { showArgs: ['Ada'] },
}
```

`args` initializes the original view. `showArgs` feeds its `show` method. `dependencies` supplies missing helpers or overrides linked ones. Keep these references stable until the data changes. Rebuilding a runtime view resets its local closure state.

**Use trusted source and sample files.** Generated projects contain source code and execute it when launched. Review copied modules and reports before sharing. Use synthetic records in screenshots.

## Development

| Path | Purpose |
| --- | --- |
| `cli.js` and `src/run.js` | CLI entry and pipeline |
| `src/` | Analysis, conversion, linking, styling and Expo export |
| `src/templates/` | Runtime and SVG code copied into drafts |
| `src/batch/` | Gallery generator and [Android checks](docs/index.html#android) |
| `examples/hello/` | Self-contained fixture for the demo |
| `examples/tasks/` | Interactive sample used by the browser comparison |
| `tests/` | Unit and integration checks |
| `docs/` | Static GitHub Pages site |

Run `npm test` after changes, and `npm run test:parity` to compare the sample app with its conversion in Chrome. It creates temporary fixtures and exercises the demo without an emulator. Run `npm run bundle` inside a generated Expo project to check the Android and iOS bundles. See the [developer guide](docs/index.html) for custom entries, Android checks and troubleshooting.

## Publish the docs

Open `docs/index.html` locally or serve the directory with `python -m http.server 8000 --directory docs`. The site uses relative links and needs no build.

After pushing to GitHub, open **Settings → Pages → Deploy from a branch**, choose **main** and **/docs**, then save. See [GitHub's publishing guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).
