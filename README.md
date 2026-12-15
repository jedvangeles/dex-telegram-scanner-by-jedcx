# DEX TG Scanner by jedcx

DEX TG Scanner is a local web app that finds Telegram links listed on tokens in DEX Screener. It covers Solana, BSC, and Ethereum. You can see which token each link came from, sort the results, and keep the links you want in folders.

## get it running

1. Install [Node.js 24 or newer](https://nodejs.org/) and clone or extract the project.
2. Open a terminal in the project folder and run:

```sh
npm ci
npm ci --prefix local/telegram
node local/build.mjs
```

3. On Windows, double-click `START-WINDOWS.cmd`. You can also run `node local/server.mjs` and open [http://127.0.0.1:8787/](http://127.0.0.1:8787/).

Keep the terminal open while using the app. Press **Ctrl+C** in that window to stop it.

The app uses the internet to load rankings, token details, and Telegram previews. You need Chrome or Edge for automatic ranking capture.

## scan dex screener rankings

1. Open **DEX Screener Listings**. Solana, BSC, and Ethereum start with their plain ranking URLs. Leave a URL box blank to skip that chain.
2. Paste your own listing URL or open **Ranking Filters**. Pick a chain, enter your minimum and maximum 24-hour volume or any other filters, and click **Apply Filters**. **Any** leaves that setting up to DEX Screener. **Reset All to Any** resets all three chains in the editor. Click **Apply Filters** to use the reset URLs.
3. Choose **Top 100–500** for each chain and click **Scrape Links**. The limit counts ranked pairs. You may get fewer Telegram links because some pairs share a link or have none.
4. Leave the Chrome or Edge capture window open. It reads the page, follows the next ranking page when needed, and closes shortly after the scan goes idle. Look for your matches in **Scanned Results**. This flow starts from the URL and reads the ranking HTML itself.

### use saved html pages

**Import Saved Rankings (backup-method, optional)** starts expanded. Click its heading to close or reopen it. Use it when you already have saved files to scan. In Chrome, save each ranking page with **Ctrl+S**, then choose **Webpage, HTML Only**. Select up to five pages for each chain, starting at page one. Each page adds up to 100 pairs to that chain's scan. New file selections add to your existing list. Use **Scrape Links** inside the import panel to scan those files, or **Clear Saved Pages** to reset the list after confirming.

## read and organize the results

Each row shows its rank, chain, Telegram name and link, type, member or subscriber count when available, token name and symbol, market cap, 24-hour volume, and contract address. Group visibility comes from the Telegram preview when available.

| control | what it does |
| --- | --- |
| telegram type filters | choose groups, channels, bots, other, or all |
| sortable column headings | switch between both sort directions and the default order |
| folder icons | hover to see the destination, then click to file the row |
| copy icon beside a name | copy that row's telegram link |
| **Copy Links** or **Download .txt** | export each visible link once in the order shown |

**Temporary Folder** clears when you reload or close the app page. Its orange **temp** label can appear alongside **Added**, **Saved**, or **Trash**. In Added or Saved Folder, turn on **Temporary** to show the tags and put those rows first in the default order. A column sort takes priority.

**Added Folder**, **Saved Folder**, and **Trash Bin** stay on your PC. A new scan updates the details for an existing link and keeps its folder. Bulk transfers ask you to confirm and follow the Telegram type filter. They skip trashed or removed rows. Text search and permission filters narrow the display and exports. Clearing a permanent folder deletes its entries after you confirm.

## check group permissions

Telegram sign-in is optional. To check permissions, click **Configure Account** and use the API ID and hash from Telegram's [API development tools](https://my.telegram.org/apps). Enter your phone number, click **Send OTP**, then enter the code. Use your two-step verification password if Telegram asks for it.

In **Added Folder** or **Saved Folder**, click **Refresh Permissions**. The text, photo, and video badges are green for allowed and red for blocked. An unknown permission has no badge. **direct join** means admin approval is unnecessary. A bot can still restrict you after joining. **join request** means an admin needs to approve you. A pink **stars** badge means the group can charge Stars for sending messages.

Use **Permission filters** to narrow the folder by those badges. If Telegram puts the checks on hold, wait for the countdown, then click **Continue Permissions Refresh** to resume the pending checks.

## update or fix a problem

- **403 or access check**. DEX Screener refused access or showed an access check. The app stops that chain when this happens. Click **Check this listing in your browser** under that chain to open the exact page that failed. If your usual browser can open it, access differed between the two browser sessions.
- **Capture window won't open**. Check that Chrome or Edge opens normally. For a custom install, set `DEX_BROWSER_PATH` to the full path of the browser program before starting the app.
- **Old screen or port already in use**. Stop the old app with **Ctrl+C** in its terminal, then start the new copy. Advanced users can set `PORT` before starting the server.
- **Keep your folders and sign-in**. Stop the app, then copy the whole `.data` directory from the old project folder to the new one. `.data/collections.sqlite` stores the permanent folders. `.data/telegram-session.json` holds the Telegram login. Keep the session file private and out of GitHub.

## work on the code

`app/page.tsx` is the main screen. `lib/scrape.ts` reads rankings and looks up token and Telegram details. The regular browser capture is in `local/listing-snapshot.mjs`. `local/server.mjs` runs the local app.

Run `node local/build.mjs` again after changing the source. Then restart the app.

See [CONTRIBUTING.md](CONTRIBUTING.md) if you want to report an issue or send a change.

## development timeline

- started with dexscreener rankings for solana, bsc, and ethereum. the results showed telegram links next to token details.
- added saved ranking pages so scans could also start from html files.
- added sorting, link exports, and folders for keeping or removing results. added permission checks for groups in added and saved.
- 2026-12-03 · added the mit license to the local and github packages.
- 2026-12-03 · added automatic ranking capture from the listing urls.
- 2026-12-03 · switched automatic capture to a regular chrome or edge window. set all ranking filters to any by default and kept saved page imports optional.
- 2026-12-03 · updated the readme with a plain guide to setup and the main features.
- 2026-12-03 · opened the optional import panel by default and added a browser link for the exact ranking page when access fails.

- 2026-12-10 · kept the original solana pair addresses and added individual lookups when a batch leaves pairs out.

## License

The scanner code is under the [MIT License](LICENSE). Include the license notice if you share the code or a modified copy. The fonts, libraries, and vendor files have their own notices in the project.
