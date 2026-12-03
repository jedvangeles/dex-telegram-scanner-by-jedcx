import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createTelegramApi } from './telegram-api.cjs';
import { readFile } from 'node:fs/promises';
import { POST } from './scrape-api.mjs';
import { openCollectionStore } from './collection-store.mjs';
import { createListingSnapshot, ListingBlockedError } from './listing-snapshot.mjs';

// keep the server and telegram session on this computer -jedcx
const host = '127.0.0.1';
const port = Number(process.env.PORT || 8787);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('PORT must be a whole number from 1 to 65535.');
  process.exit(1);
}
const origin = 'http://' + host + ':' + port;
const requestOrigins = new Set([origin, 'http://localhost:' + port]);
const maxBody = 32000;
const maxCollectionBody = 12 * 1024 * 1024;
const collections = openCollectionStore();
// share one browser for all chains in a scan -jedcx
const snapshots = createListingSnapshot();
const telegram = createTelegramApi(fileURLToPath(new URL('../.data/telegram-session.json', import.meta.url)), collections);
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/assets/main.js', ['assets/main.js', 'text/javascript; charset=utf-8']],
  ['/assets/main.css', ['assets/main.css', 'text/css; charset=utf-8']],
  ['/favicon.svg', ['favicon.svg', 'image/svg+xml']],
  ['/jedcx-logo.png', ['jedcx-logo.png', 'image/png']],
  ['/fonts/instrument-sans.woff2', ['fonts/instrument-sans.woff2', 'font/woff2']],
  ['/fonts/TG-Country-Flags.ttf', ['fonts/TG-Country-Flags.ttf', 'font/ttf']],
  ['/fonts/instrument-serif.woff2', ['fonts/instrument-serif.woff2', 'font/woff2']],
]);

function send(response, status, body, type = 'text/plain; charset=utf-8') {
  response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "frame-ancestors 'none'; base-uri 'none'", 'Referrer-Policy': 'no-referrer' });
  response.end(body);
}

async function readBody(request, limit) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > limit) throw Object.assign(new Error('This request is too large.'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function sendJson(response, status, data) {
  send(response, status, JSON.stringify(data), 'application/json');
}

const server = createServer(async (request, response) => {
  const pathname = request.url?.split('?')[0];
  if (!requestOrigins.has('http://' + request.headers.host)) {
    send(response, 403, 'Open ' + origin + ' in your browser.');
    return;
  }
  try {
    if (pathname === '/api/telegram' && request.method === 'GET') {
      return sendJson(response, 200, telegram.status());
    }
    if (pathname === '/api/account/reconfigure' || pathname === '/api/telegram/permissions') {
      if (request.method !== 'POST') return sendJson(response, 405, { error: 'Send a POST request.' });
      if (request.headers.origin !== 'http://' + request.headers.host) {
        return sendJson(response, 403, { error: 'Open the local app to configure Telegram or check permissions.' });
      }
      if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? '')) {
        return sendJson(response, 415, { error: 'Send a JSON request.' });
      }
      const client = new AbortController();
      const disconnect = () => client.abort();
      response.once('close', disconnect);
      try {
        const bytes = await readBody(request, pathname === '/api/telegram/permissions' ? 60000 : 4096);
        const body = JSON.parse(bytes.toString('utf8'));
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new SyntaxError();
        const signal = AbortSignal.any([client.signal, AbortSignal.timeout(85000)]);
        const data = pathname === '/api/account/reconfigure'
          ? await telegram.configure(body, signal) : await telegram.refresh(body, signal);
        if (!response.destroyed) sendJson(response, 200, data);
      } catch (error) {
        if (!response.destroyed) return sendJson(response, error.status ?? (error instanceof SyntaxError ? 400 : 500), {
          error: error.status ? error.message : error instanceof SyntaxError ? 'This request could not be read.' : 'The local server could not complete this request.',
          retryAfter: error.retryAfter || 0,
        });
      } finally {
        response.off('close', disconnect);
      }
      return;
    }
    // the local page can change folders after the origin check
    if (pathname === '/api/collections') {
      if (request.method === 'GET') return sendJson(response, 200, { entries: collections.list(), changed: 0 });
      if (request.method !== 'POST') return sendJson(response, 405, { error: 'Use GET or POST for collections.' });
      if (request.headers.origin !== 'http://' + request.headers.host) {
        return sendJson(response, 403, { error: 'Open the local app to modify collections.' });
      }
      if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? '')) {
        return sendJson(response, 415, { error: 'Send a JSON request.' });
      }
      try {
        const bytes = await readBody(request, maxCollectionBody);
        return sendJson(response, 200, collections.change(JSON.parse(bytes.toString('utf8'))));
      } catch (error) {
        if (error.code?.startsWith('ERR_SQLITE')) throw error;
        return sendJson(response, error.status ?? 400, { error: error instanceof SyntaxError ? 'This request could not be read.' : error.message });
      }
    }
    if (pathname === '/api/scrape' && request.method === 'POST') {
      const from = request.headers.origin;
      if (from && !requestOrigins.has(from)) {
        send(response, 403, 'This app only accepts requests from its local page.');
        return;
      }
      // stop the scan if the page cancels it or closes -jedcx
      const client = new AbortController();
      const disconnect = () => client.abort();
      response.once('close', disconnect);
      try {
        const body = await readBody(request, maxBody);
        const result = await POST(new Request(origin + pathname, { method: 'POST', body, signal: client.signal }),
          snapshots.capture, error => error instanceof ListingBlockedError);
        const payload = await result.text();
        if (!response.destroyed) send(response, result.status, payload, result.headers.get('Content-Type') || 'application/json');
      } catch (error) {
        if (!response.destroyed) {
          if (error.status === 413) return sendJson(response, 413, { error: error.message });
          throw error;
        }
      } finally {
        response.off('close', disconnect);
      }
      return;
    }
    const asset = assets.get(pathname);
    if (asset && (request.method === 'GET' || request.method === 'HEAD')) {
      const content = await readFile(new URL('./web/' + asset[0], import.meta.url));
      send(response, 200, request.method === 'HEAD' ? '' : content, asset[1]);
      return;
    }
    send(response, 404, 'Page not found.');
  } catch (error) {
    console.error(error);
    if (!response.headersSent) sendJson(response, 500, { error: 'The local server could not complete this request.' });
  }
});

server.on('close', () => {
  collections.close();
  void telegram.close();
  void snapshots.close();
});
// close any open capture tabs when the terminal stops the server -jedcx
function shutdown() {
  server.close();
  server.closeAllConnections();
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
server.on('error', error => {
  console.error(error.code === 'EADDRINUSE'
    ? 'Port ' + port + ' is already in use. Close the other server or set a different PORT.'
    : error.message);
  process.exitCode = 1;
});
server.listen(port, host, () => {
  console.log('DEX tokens TG Scanner by jedcx');
  const address = origin + '/';
  console.log('Local address: ' + address);
  if (process.platform === 'win32' && process.argv.includes('--open')) {
    const browser = spawn('explorer.exe', [address], { detached: true, stdio: 'ignore' });
    browser.on('error', () => console.log('Open the address above in your browser.'));
    browser.unref();
  }
  console.log('Keep this window open while using the scraper. Press Ctrl+C to stop.');
});


