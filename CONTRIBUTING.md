# Contributing to DEX TG Scanner by jedcx

Start with [the scan page](app/page.tsx), [the scraper](lib/scrape.ts), and [the local server](local/server.mjs). Folder storage is in [the collection store](local/collection-store.ts).

## Report a bug or suggest a change

Open an issue with your OS, Node.js version, the steps to reproduce it, and what you expected to happen. When reporting an import issue, use a small sample page or a public URL you can share. Keep your session file, API hash, login codes, and local data out of issues and pull requests.

## Send a change

Fork the repo, make a branch, and keep the pull request focused. Follow the setup steps in [README.md](README.md) and describe what you tested.

- Build the app and try one listing URL or a saved HTML page.
- For folder or filter changes, check that the visible rows and the export agree.
- Permission checks need your own Telegram login. Scanning works without one.

Send source changes and the lockfile if a dependency changes.

The local build files are generated. Review or edit their source, then run `node local/build.mjs` to check your changes.
