# Contributing to Plekt Companion

Open an issue before starting anything larger than a small fix. Report security problems as described in
[SECURITY.md](SECURITY.md).

## Set up

You need Node.js 22.19 or later.

```bash
npm install
npm run check     # tests, then Mozilla's extension linter
npm run package   # zips for both browsers in artifacts/
```

## Load a build

Run `npm run build` first, and again after each change.

- **Chrome, Edge or Brave:** open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and
  pick `dist/chrome`.
- **Firefox:** open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and pick
  `dist/firefox/manifest.json`. Firefox removes it when it closes.

## Layout

| Path | Purpose |
| --- | --- |
| `src/` | What the browser runs. Plain JavaScript modules, no bundler |
| `src/background/` | Background worker |
| `src/popup/`, `src/options/` | Toolbar popup and settings page |
| `scripts/manifest.js` | The manifest for each browser |
| `test/` | Tests, run with `node --test` |

## Rules

- Add a permission only with the feature that needs it.
- Load no remote code.
- The version lives only in `package.json`.
- Never commit real tokens, cookies, account ids or watch history, including in test data.
