# Security Policy

Only the latest version on `main` receives security fixes.

## Reporting a vulnerability

Please do not open a public issue. Use **Security → Report a vulnerability** on this repository.

Include what the problem is, how to repeat it, and the extension and browser versions. Leave out real tokens,
cookies and watch history.

## Rules this extension follows

- It sends data only to the Plekt address the user enters. There is no analytics. [PRIVACY.md](PRIVACY.md)
  lists what is sent.
- It reads nothing from a service until the user has accepted the warning about it.
- Cookies are never read, stored or sent to Plekt.
- The Companion token stays in the browser's local extension storage. It is never synced, logged or given to a web page.
- Permissions are requested only when a feature needs them.
