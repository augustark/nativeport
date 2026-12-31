# APP_TITLE

An Expo app converted from a web project.

```sh
npm install
npm start
```

## Folders

| Folder | Contents |
| --- | --- |
| `src/app` | Routes. Each file is one screen address. |
| `src/screens` | The converted screens. `index.tsx` has the views, `pieces.tsx` the smaller parts, `helpers.ts` the functions they use. |
| `src/components` | Interface parts that several screens share. |
| `src/utils` | Plain logic, copied unchanged. |
| `src/dom` | Lets converted views keep using calls such as `append` and `classList`. |
| `src/theme.ts` | Styles converted from the CSS. |
| `src/samples.ts` | Sample data for the preview screens. |
| `docs/conversion.md` | What still needs work by hand. |

## Finish a screen

1. Open its route in `src/app` and replace `Preview` with the view you want.
2. Pass real data in `args` or `showArgs`, and any missing helpers in `dependencies`.
3. Remove `// @ts-nocheck` from a file when you add its types.
