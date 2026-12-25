# Plekt Companion

Browser extension for [Plekt](https://github.com/Lasikiewicz/plekt), the self-hosted watch history app.

Sends what a Netflix or Prime Video profile has watched, on any device, to your own Plekt.

Companion is not made or approved by Netflix or Amazon. It reads your own watch history from their websites
automatically. Their terms do not allow automated tools, so they could block or restrict your account. It reads slowly to
reduce load, but this does not remove the risk. Turn it on only if you accept that.

**[Set up Companion](docs/setup.md)** | [Privacy policy](PRIVACY.md) |
[Downloads](https://github.com/Lasikiewicz/plekt-companion/releases)

The Firefox download is signed by Mozilla. The Chrome download is a folder you load yourself. Companion is in neither
browser's store. It is an early version. Of the Amazon addresses, only `amazon.co.uk` has been tried with a real
account.

## How it works

1. In Plekt, open Settings, Connections, Plekt Companion and add this browser. Copy the address and the token into the
   extension's settings.
2. Turn on Netflix, Prime Video or both, accept the note above, and choose the profile that is open. Only that profile is
   ever sent. For Prime Video, first pick the address you use: `primevideo.com` or your Amazon address.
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

Companion can reach no website when you install it. It asks for one address at a time, when you connect that address.
Your browser may say at installation that Companion could ask for access to any website: that is because your Plekt can be
at any address.

| Permission | Why |
| --- | --- |
| Your Plekt address | Asked when you connect. Plain `http://` works only for addresses on your own network |
| `www.netflix.com` | Asked when you turn on Netflix, to read the history |
| Your Prime Video address | Asked when you turn on Prime Video. Browsers can only allow a whole site, so **on an Amazon address this covers the whole site, shop included**. Companion opens only the Prime Video history, its later pages and progress |
| Storage | Keeps the settings, the token and what is waiting to be sent, in this browser only |
| Alarms | The timer |
| Web requests | While history is being read, Companion sees the addresses of requests to that one service, to notice a change of profile or a sign-in page, so that nothing is taken from the wrong profile. It does not look inside them, keep them, block them or change them |

## Privacy

Your history goes only to your own Plekt server. There is no analytics, and your cookies are never read, stored or sent
to Plekt. The [privacy policy](PRIVACY.md) lists everything that is sent.

## Development

```bash
npm install
npm run check
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for loading a build in your browser and making a release.

## License

[AGPL-3.0](LICENSE), the same as Plekt.
