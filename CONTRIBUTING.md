# Contributing to Plekt Companion

Open an issue before starting anything larger than a small fix. Report security problems as described in
[SECURITY.md](SECURITY.md).

## Set up

You need Node.js 22.19 or later.

```bash
npm install
npm run check     # tests, then Mozilla's extension linter
npm run package   # files for both browsers in artifacts/, with their checksums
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
| `scripts/package.js`, `zip.js` | The files for a release. The same source always gives the same bytes |
| `test/` | Tests, run with `node --test` |

## Rules

- Add a permission only with the feature that needs it.
- The background worker makes every request. Pages never see the saved token.
- The browser can stop the worker at any moment. Save items and the next position in one write.
- Which plays count, and what is sent on, is decided by Plekt. The upload contract is `docs/companion.md` in the Plekt
  repository.
- Every request to a service goes through its slow line in `pace.js`, one at a time. Never repeat one that got no answer.
- Nothing is read from a service before the user accepts the warning in `src/lib/services.js`. Its text was agreed with the
  project owner.
- What is sent to Plekt is listed in `PRIVACY.md`, in a test and, for Firefox, in the manifest. Change them together.
- Load no remote code, and add no logos of the services.
- The version lives only in `package.json`.
- Never commit real tokens, cookies, account ids or watch history, including in test data.

## Make a release

Only the project owner publishes. The Chrome download is an unpacked build, and the Firefox one is signed by Mozilla
without being listed in its store.

1. Raise the version in `package.json`, also for a build you give to one tester. Mozilla never accepts the same version
   twice. Chrome can keep running old background code after the files were replaced, also with a new version, until
   Companion is reloaded in `chrome://extensions`.
2. Run `npm ci`, `npm run check` and `npm run package`. Note the checksums it prints.
3. On [addons.mozilla.org](https://addons.mozilla.org/developers/), choose **Submit a New Add-on**, or **Upload New
   Version** later, then **On your own**, and upload `plekt-companion-firefox-<version>-unsigned.zip`. Nothing is minified
   or bundled, so answer **No** to the question about source code.
4. When Mozilla has signed it, download the `.xpi` and name it `plekt-companion-firefox-<version>.xpi`.
5. Install both files in clean browser profiles, as [docs/setup.md](docs/setup.md) says, connect to a test Plekt and
   complete one sync.
6. Publish a GitHub release with the `.xpi` and `plekt-companion-chrome-<version>.zip`. Never attach the unsigned file.

When an older Companion must stop working, raise `COMPANION_MIN_EXTENSION_VERSION` in Plekt after the new one is
published.
