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

## Commands

Run `node cli.js --help` for usage. Paths resolve from your working directory.

| Goal | Command |
| --- | --- |
| Inspect dependencies and browser APIs | `node cli.js analyze ../web audit` |
| Extract reusable modules only | `node cli.js convert ../web core-run` |
| Generate native drafts and linked views | `node cli.js convert ../web converted el` |
| Build a gallery with sample inputs | `node cli.js batch ../web gallery el samples.js` |
| Export your own Expo entry point | `node cli.js expo converted mobile ./preview/App.jsx` |

Replace `el` with your helper name. It should follow `el(tag, props, ...children)`. NativePort matches calls by name. Omitting the batch samples file creates a gallery that identifies missing inputs. The default Expo entry is specific to the [Anemoly pilot](examples/anemoly/README.md), so pass an entry for other projects.

## What converts

| Input | Output |
| --- | --- |
| Static ES modules with portable dependencies | Unchanged source files under `core/` |
| Supported nested helper calls and synchronous views | Named React components, direct JSX where possible |
| `replaceChildren`, `textContent`, basic input and click handlers | JSX or a small stateful rendering runtime |
| Supported CSS classes, design tokens and SVG helpers | Native styles and SVG primitives |

Start with JavaScript projects using explicit relative imports and named element helpers. TypeScript, arbitrary browser APIs, full CSS cascade behavior, asynchronous DOM updates and application storage need separate migration work. A successful build does not establish visual or behavioral equivalence.

## Reading the output

1. Check `review.md` for skipped calls, empty elements and missing dependencies.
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
| `examples/anemoly/` | Optional app-specific viewer and tests |
| `tests/` | Unit and integration checks |
| `docs/` | Static GitHub Pages site |

Run `npm test` after changes. It creates temporary fixtures and exercises the demo without an emulator. Run `npm run bundle` inside a generated Expo project to check the Android and iOS bundles. See the [developer guide](docs/index.html) for custom entries, Android checks and troubleshooting.

## Publish the docs

Open `docs/index.html` locally or serve the directory with `python -m http.server 8000 --directory docs`. The site uses relative links and needs no build.

After pushing to GitHub, open **Settings → Pages → Deploy from a branch**, choose **main** and **/docs**, then save. See [GitHub's publishing guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).
