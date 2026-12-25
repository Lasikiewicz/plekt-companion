# Plekt Companion

Browser extension for [Plekt](https://github.com/Lasikiewicz/plekt), the self-hosted watch history app.

Sends what a Netflix or Prime Video profile has watched, on any device, to your own Plekt.

**Early development. There is no release yet.** Netflix works in Chrome and Firefox when you load a build yourself.
Prime Video is built but has had very little testing with a real account.

## How it works

1. In Plekt, open Settings, Connections, Plekt Companion and add this browser. Copy the address and the token into the
   extension's settings.
2. Turn on Netflix, Prime Video or both, and choose the profile that is open. Only that profile is ever sent. For Prime
   Video, first pick the address you use: `primevideo.com` or your Amazon address.
3. Import your existing history, or start from now.

The extension then reads the profile's history every 3 hours while the browser is open, or when you press
**Sync now**. This includes watches from a TV or phone. Plekt decides what counts as watched, and asks you when a title
or date is unclear.

- Both services list only the latest watch of each title.
- Netflix stops answering a browser that asks too much, and Amazon may do the same, so Companion reads slowly: a long
  Netflix history can take a few hours.
  Closing the browser only pauses the import. Import in one browser at a time.
- The browser has to be open and signed in, with the chosen profile open. If another profile is open, nothing is sent and
  the extension says so.
- Prime Video can ask you to sign in again before it shows your history. The extension then says so.
- Prime Video shows no progress for titles it no longer offers. Those wait for your review in Plekt. Trailers are left out,
  and something you just watched is sent about half an hour after you stop.
- The two services do not document these pages. When one changes them, reading stops with a message until Companion is updated.
- Needs a Plekt version that has the Plekt Companion card in Settings, Connections.

## Permissions

| Permission | Why |
| --- | --- |
| Your Plekt address | Asked when you connect. Plain `http://` works only for addresses on your own network |
| `www.netflix.com` | Asked when you turn on Netflix, to read the history |
| Your Prime Video address | Asked when you turn on Prime Video. Browsers can only allow a whole site, so on an Amazon address this covers the shop too. Companion only opens the Prime Video history, its later pages and progress |
| Storage | Keeps the settings, the token and what is waiting to be sent, in this browser only |
| Alarms | The timer |
| Web requests | Notices a profile switch while history is being read, so nothing is taken from the wrong profile. It blocks and changes nothing |

## Privacy

- Data goes only to your own Plekt server: titles, dates, how much was watched, the profile's name and id, the time zone,
  and the extension version and browser. There is no analytics.
- Your cookies are never read, stored or sent to Plekt. Your browser adds its own cookies to requests to each service.

## Development

```bash
npm install
npm run check
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for loading a build in your browser.

## License

[AGPL-3.0](LICENSE), the same as Plekt.
