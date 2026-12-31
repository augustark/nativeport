# Anemoly integration

This optional example uses the Weight module, styles and fonts from a separate Anemoly web checkout. The public demo needs none of those files. Run these commands from the NativePort root with trusted source and a local Chromium executable.

```sh
node cli.js convert ../anemoly phase-6 el
npm run test:weight
node examples/anemoly/weight-pilot.mjs phase-6
npm run viewer -- ../anemoly phase-6
npm run viewer-check -- /path/to/chrome phase-6
npm run compare -- /path/to/chrome phase-6 phase-7
```

Open `phase-6/viewer.html` to compare the original Weight views with React Native Web. The viewer embeds local assets and sample data. History, Patterns and editing include preview adapters.

`phase-7/index.html` ranks pixel differences across three views, three states, two themes and three widths. Pink marks pixels whose RGB channels differ by more than 24 in at least one channel. The comparison freezes the sample date and excludes viewer controls. It replaces numbered PNGs and reports in the supplied comparison directory.

## Native previews

```sh
node cli.js expo phase-6 weight-preview
node cli.js batch ../anemoly gallery el examples/anemoly/samples.js
```

The first command uses `viewer/App.jsx`. The second builds a gallery from every discovered view factory. Sample adapters may return placeholders or disable actions. Use the generic gallery checker in `src/batch/check.mjs` for batch runs.

The separate `examples/anemoly/android-check.mjs` targets an installed Weight preview with the Android package `dev.nativeport.preview`. It exercises editing, validation, navigation and restart behavior on a disposable emulator. Supply its serial and a new results folder.

```sh
node examples/anemoly/android-check.mjs emulator-5554 weight-results
```
