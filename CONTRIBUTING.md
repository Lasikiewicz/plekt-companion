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
| `src/background/worker.js` | Browser events, the timer and requests from the pages |
| `src/background/sync.js` | One sync: queue, checkpoints and first sync. Each service has its own engine |
| `src/background/netflix.js`, `primevideo.js` | Reading each service |
| `src/background/pace.js`, `switches.js` | The slow pace, and noticing profile switches and sign-in pages |
| `src/lib/services.js` | The names and addresses of the services |
| `src/background/plekt.js`, `state.js` | Calls to Plekt, and what is stored |
| `src/lib/` | Address rules, messages and other code shared with the pages |
| `src/popup/`, `src/options/` | Toolbar popup and settings page |
| `scripts/manifest.js` | The manifest for each browser |
| `test/` | Tests, run with `node --test` |

## Rules

- Add a permission only with the feature that needs it.
- The background worker makes every request. Pages never see the saved token.
- The browser can stop the worker at any moment. Save items and the next position in one write.
- Which plays count, and what is sent on, is decided by Plekt. The upload contract is `docs/companion.md` in the Plekt
  repository.
- Every request to a service goes through its slow line in `pace.js`, one at a time. Never repeat one that got no answer.
- Load no remote code.
- The version lives only in `package.json`.
- Never commit real tokens, cookies, account ids or watch history, including in test data.
