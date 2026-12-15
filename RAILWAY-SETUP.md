# Personal Railway deployment

Copy Dockerfile, .dockerignore and railway-private.mjs into the repository root beside package.json. These are add-on files. They work with either of the two jedvangeles repositories named dex-telegram-scanner-by-jedcx and global-telegram-manager-by-jedcx. Keep the existing app files. Commit and push with GitHub Desktop.

## Set up each service separately

1. Use New → Empty Service in a Railway project. Give the service a name.
2. Attach its own volume at /app/.data (include the dot). Use one replica. Only the mounted directory persists. The launcher checks Railway's mount path before serving requests.
3. In Variables add APP_PASSWORD. Use a unique password manager-generated value of 32 random letters and numbers. Set PORT to 8080. Do not put the password in a Git file.
4. In Settings connect the matching GitHub repository and branch. Keep the repository root and leave custom build and start commands empty. Apply pending changes. The Dockerfile uses Node 24 and picks the app automatically.
5. Generate a domain under Settings → Networking → Public Networking using port 8080. Set APP_DOMAIN in Variables to that exact hostname with no scheme, port, path or trailing slash. Deploy changes. Update the hostname if you rename your domain.
6. In a new private window open the HTTPS address. The browser must ask for a username and password. The username is jedcx. Enter this service's APP_PASSWORD. If the page opens without authentication in a clean browser, stop the service and investigate before connecting Telegram.
7. Use Configure Account within the protected app. Sign in separately for each app you need. Never upload your local session, phone codes or SQLite files to GitHub. For DEX, Telegram sign-in is optional for basic scans. Use it for permission checks.
8. Save a test item, redeploy and check that it remains. Close all private windows when done. Anyone who knows the dashboard login can use the same Telegram session and data. Use a trusted personal device. Do not share access. Rotate APP_PASSWORD and revoke the Telegram session in Telegram Devices if access is compromised.

## Troubleshooting

- A startup error about a missing volume or password means that setting must be applied to the app service in the active environment.
- A host error means APP_DOMAIN needs to match the current hostname. Apply changes after editing.
- A 502 after startup can mean the domain target port differs from PORT. Also check deployment logs for a failed build or process exit.
- A limited trial can restrict outbound Telegram access. Local files, SQLite history and Telegram sessions do not migrate automatically.
- DEX includes Chromium and a virtual display. The remote browser is not visible on your PC. If a listing needs user interaction or Chromium cannot run in the container, use Import Saved Rankings with HTML saved locally. Do not disable the browser sandbox.
- The app's local console address is internal. Use only the Railway HTTPS address. Existing desktop launchers still work locally.

## Verification scope

Tested the gateway locally on Node 24 against both app servers with simulated Railway headers and mount settings. Confirmed protected home and data routes, blocked cross-site writes, and same-origin form validation. No Docker build, real Railway deployment, Telegram login or live ranking capture was performed.
