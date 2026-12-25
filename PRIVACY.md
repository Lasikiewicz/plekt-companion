# Privacy policy

Plekt Companion reads your own Netflix and Prime Video watch history and sends it to your own Plekt server. It goes
nowhere else. The people who make Companion receive nothing. There is no analytics, advertising or crash reporting, and
nothing is sold or shared.

Companion is not made or approved by Netflix or Amazon.

## Before anything is read

Companion reads nothing from a service until you have accepted the note about that service in its settings. Turning a
service off stops the reading.

## What is sent to your Plekt

| What | Details |
| --- | --- |
| Your Companion token | With every request, so that Plekt knows it is you |
| The service and profile | Netflix or Prime Video, and the id and name of the profile you chose |
| Each entry in that profile's history | Title, episode title, season and episode number, year, film or episode, whether it looks like a trailer, the service's id for it, when it was watched, how much was watched, whether the service counts it as finished, and for Netflix how long the last session was |
| Your choice about existing history | Import it, or start from now |
| Technical data | Companion's version, whether the browser is Chrome or Firefox, and your time zone. Plekt shows the version in its settings and uses the time zone to put a watch on the right day |

Technical data is optional in Firefox: choose it when you install Companion, or later in `about:addons`, Plekt Companion,
**Permissions and data**. Without it, Plekt uses its own time zone. Chrome has no such choice.

What Plekt then does with a watch, such as sending it to your media servers, Trakt or Simkl, depends on what you have
connected in Plekt.

If your Plekt address starts with `http://`, nothing on the way is encrypted. Companion allows that only for addresses on
a home network or private VPN, and asks you first.

## What is read and not sent

- To read your history, Companion opens the service's own pages in the background with the sign-in your browser already
  has. It takes the fields above and drops the rest.
- Your cookies and passwords are never read, stored or sent to Plekt. The browser adds its own cookies to requests to
  the service, as it does for any page.
- While history is being read, Companion looks at the addresses of requests your browser makes to that one service, only
  to notice a change of profile. It does not look inside them or keep them.
- Other profiles are not sent. Companion reads which profile is open, and stops if it is not the one you chose.

## What is kept in the browser

Your Plekt address, the token, your choices, the profile's name and id, how far reading has got, entries that wait to be
sent, and counts. It is kept in the extension's own storage on this computer and is not synced to other browsers.

**Disconnect** in Companion's settings erases all of it, and so does removing the extension. To stop a token from
working, revoke that browser in Plekt under Settings, Connections, Plekt Companion. Watches that Plekt already has stay
there until you remove them in Plekt.

## Copy details

**Copy details** puts a short technical text on your clipboard for a bug report. It holds no token, address, title or
profile name. It is sent only if you paste it somewhere.

## Changes and questions

Changes to this policy appear in this file, and its history shows each one. Ask questions in an
[issue](https://github.com/Lasikiewicz/plekt-companion/issues). Report security problems as described in
[SECURITY.md](SECURITY.md).
