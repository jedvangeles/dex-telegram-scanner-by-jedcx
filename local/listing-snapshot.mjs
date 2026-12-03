import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { delimiter, isAbsolute, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const maxHtmlLength = 12 * 1024 * 1024;
const maxMessageLength = maxHtmlLength * 4 + 4096;

export class ListingBlockedError extends Error {}

// use an installed browser so the app has no extra download -jedcx
async function browserPath() {
  const win = process.platform === 'win32';
  const names = win ? ['chrome.exe', 'msedge.exe', 'chromium.exe']
    : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'];
  const paths = process.env.DEX_BROWSER_PATH ? [resolve(process.env.DEX_BROWSER_PATH)] : [
    ...(win ? [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]
      .filter(Boolean).flatMap(directory => [
        join(directory, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        join(directory, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      ]) : []),
    ...(process.platform === 'darwin' ? ['/Applications', join(homedir(), 'Applications')].flatMap(directory => [
      join(directory, 'Google Chrome.app', 'Contents', 'MacOS', 'Google Chrome'),
      join(directory, 'Microsoft Edge.app', 'Contents', 'MacOS', 'Microsoft Edge'),
    ]) : []),
    ...(process.env.PATH ?? '').split(delimiter).filter(isAbsolute).flatMap(directory => names.map(name => join(directory, name))),
  ];
  for (const path of paths) {
    try {
      await access(path, win ? constants.F_OK : constants.X_OK);
      return path;
    } catch {
      // check the next browser install path
    }
  }
  throw new Error('Chrome or Edge was not found. Install one to use automatic listing capture.');
}

// chromium sends one json message at a time through the pipe, ending with a zero byte -jedcx
function connectToBrowser(child) {
  const writing = child.stdio[3];
  const reading = child.stdio[4];
  let pendingBytes = Buffer.alloc(0);
  let nextId = 0;
  let failure;
  const commands = new Map();
  const listeners = new Set();

  function disconnect(error) {
    if (failure) return;
    failure = error;
    for (const { finish } of commands.values()) finish(error);
    listeners.clear();
  }
  const closed = new Promise(resolveClosed => {
    child.once('close', () => {
      disconnect(new Error('The background browser closed.'));
      resolveClosed();
    });
  });
  child.once('error', disconnect);
  writing.on('error', disconnect);
  reading.on('error', disconnect);
  reading.on('end', () => disconnect(new Error('The background browser stopped responding.')));
  reading.on('data', chunk => {
    if (failure) return;
    pendingBytes = Buffer.concat([pendingBytes, chunk]);
    if (pendingBytes.length > maxMessageLength) {
      disconnect(new Error('The ranking page was too large to capture.'));
      return;
    }
    let boundary;
    while ((boundary = pendingBytes.indexOf(0)) !== -1) {
      const packet = pendingBytes.subarray(0, boundary);
      pendingBytes = pendingBytes.subarray(boundary + 1);
      let message;
      try {
        message = JSON.parse(packet.toString('utf8'));
      } catch {
        disconnect(new Error('The browser returned an invalid capture response.'));
        return;
      }
      if (message.id) {
        const command = commands.get(message.id);
        if (command) command.finish(message.error && new Error(message.error.message), message.result);
      } else if (message.method) {
        for (const listener of listeners) listener(message);
      }
    }
  });

  function send(method, params, sessionId, signal = AbortSignal.timeout(10000)) {
    if (failure) return Promise.reject(failure);
    if (signal.aborted) return Promise.reject(signal.reason);
    return new Promise((resolveCommand, reject) => {
      const id = ++nextId;
      const abort = () => finish(signal.reason);
      const finish = (error, result) => {
        if (!commands.delete(id)) return;
        signal.removeEventListener('abort', abort);
        if (error) reject(error);
        else resolveCommand(result);
      };
      commands.set(id, { finish });
      signal.addEventListener('abort', abort, { once: true });
      const command = JSON.stringify({ id, method, params, sessionId }) + '\0';
      writing.write(command, error => { if (error) finish(error); });
    });
  }

  return {
    send,
    onMessage(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    get alive() { return !failure; },
    closed,
  };
}

async function launchBrowser() {
  const executable = await browserPath();
  const profile = await mkdtemp(join(tmpdir(), 'dex-tg-capture-'));
  let child;
  let connection;
  let closing;
  function close() {
    closing ??= (async () => {
      if (connection) {
        const timer = AbortSignal.timeout(1200);
        await connection.send('Browser.close', undefined, undefined, timer).catch(() => {});
        await Promise.race([connection.closed, delay(600)]);
        if (child.exitCode === null && child.signalCode === null) child.kill();
        await Promise.race([connection.closed, delay(1200)]);
      }
      await rm(profile, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    })();
    return closing;
  }

  try {
    // use an isolated profile and a private pipe. there is no debugging port -jedcx
    // open a regular browser window and read the page once it loads -jedcx
    child = spawn(executable, ['--remote-debugging-pipe', '--user-data-dir=' + profile,
      '--no-first-run', '--no-default-browser-check', 'about:blank'], {
      windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'],
    });
    connection = connectToBrowser(child);
    await connection.send('Browser.getVersion', undefined, undefined, AbortSignal.timeout(12000));
    return { connection, close };
  } catch {
    await close();
    throw new Error('The capture window could not open. Check that Chrome or Edge opens normally.');
  }
}

// keep the requested chain, page, and filters even if the query keys are reordered -jedcx
function matchesListing(input, listing) {
  const url = URL.parse(input);
  if (!url || url.protocol !== 'https:' || !['dexscreener.com', 'www.dexscreener.com'].includes(url.hostname) ||
      url.username || url.password || url.port || url.pathname.replace(/\/$/, '') !== listing.pathname) return false;
  const expected = new URLSearchParams(listing.search);
  expected.sort();
  url.searchParams.sort();
  return url.searchParams.toString() === expected.toString();
}

const snapshotExpression = `(() => {
  if (!document.body || document.readyState === 'loading') return null;
  const title = document.title + ' ' + [...document.querySelectorAll('h1,h2')].slice(0, 5).map(el => el.innerText).join(' ');
  const html = document.documentElement.outerHTML;
  return {
    url: location.href,
    blocked: /just a moment|verify (?:that )?you are human|access denied|attention required|request blocked/i.test(title),
    empty: /nothing to see here(?:\\.{3}|…)|no (?:pairs|results) found/i.test(document.body.innerText.slice(0, 6000)),
    html: html.length <= ${maxHtmlLength} ? html : null,
  };
})()`;

function denied(status) {
  // report access errors at the listing instead of asking for a file -jedcx
  return new ListingBlockedError(status === 403 ? 'DEX Screener denied access to this listing (HTTP 403).'
    : status === 429 ? 'DEX Screener rate-limited this listing (HTTP 429).'
    : 'DEX Screener showed an access check instead of its rankings.');
}

async function capturePage(connection, listing, read, signal) {
  const { targetId } = await connection.send('Target.createTarget', { url: 'about:blank' }, undefined, signal);
  let stopListening;
  try {
    const { sessionId } = await connection.send('Target.attachToTarget', { targetId, flatten: true }, undefined, signal);
    const command = (name, args) => connection.send(name, args, sessionId, signal);
    const { frameTree } = await command('Page.getFrameTree');
    const frameId = frameTree.frame.id;
    let blockedNavigation = false;
    let status;
    let accessCheck = false;
    stopListening = connection.onMessage(message => {
      const { method, params } = message;
      if (message.sessionId !== sessionId) return;
      if (method === 'Fetch.requestPaused') {
        const allowed = params.frameId === frameId && matchesListing(params.request.url, listing);
        if (!allowed && params.frameId === frameId) blockedNavigation = true;
        const request = { requestId: params.requestId };
        void command(allowed ? 'Fetch.continueRequest' : 'Fetch.failRequest',
          allowed ? request : { ...request, errorReason: 'BlockedByClient' }).catch(() => {});
      }
      if (method === 'Network.responseReceived' && params.frameId === frameId && params.type === 'Document') {
        status = params.response.status;
        accessCheck = Object.entries(params.response.headers ?? {}).some(([name, value]) =>
          name.toLowerCase() === 'cf-mitigated' && String(value).toLowerCase() === 'challenge');
      }
    });
    await command('Network.enable');
    await command('Fetch.enable', { patterns: [{ resourceType: 'Document', requestStage: 'Request' }] });
    const navigation = await command('Page.navigate', { url: listing.href });
    const checkResponse = () => {
      if (status === 403 || status === 429 || accessCheck) throw denied(status === 403 || status === 429 ? status : undefined);
      if (blockedNavigation) throw new Error('DEX Screener redirected away from the requested rankings.');
      if (status >= 400) throw new Error('DEX Screener returned HTTP ' + status + ' for this listing.');
    };
    checkResponse();
    if (navigation.errorText) throw new Error('The capture window could not reach this listing.');

    // wait until the rendered ranks settle so a loading state is not imported -jedcx
    let previous;
    let parseError;
    while (!signal.aborted) {
      checkResponse();
      const evaluation = await command('Runtime.evaluate', { expression: snapshotExpression, returnByValue: true });
      checkResponse();
      const page = evaluation.result.value;
      if (page && matchesListing(page.url, listing)) {
        if (page.blocked) throw denied();
        if (page.html === null) throw new Error('The ranking page was too large to capture.');
        let parsed;
        try {
          parsed = read(page.html);
        } catch (error) {
          parseError = error;
        }
        if (parsed && (parsed.ranked.length || page.empty)) {
          const signature = JSON.stringify(parsed);
          if (signature === previous) return parsed;
          previous = signature;
        } else {
          previous = undefined;
        }
      }
      try {
        await delay(450, undefined, { signal });
      } catch (error) {
        if (signal.reason?.name === 'TimeoutError' && parseError) throw parseError;
        throw error;
      }
    }
    signal.throwIfAborted();
  } finally {
    stopListening?.();
    await connection.send('Target.closeTarget', { targetId }, undefined, AbortSignal.timeout(1500)).catch(() => {});
  }
}

// reuse the browser between pages and close it when the scan is idle -jedcx
export function createListingSnapshot({ start = launchBrowser, idleMs = 8000, pageMs = 26000 } = {}) {
  let browser;
  let starting;
  let closing;
  let idle;
  let captures = 0;

  async function close() {
    clearTimeout(idle);
    if (closing) return closing;
    const current = browser;
    browser = undefined;
    if (current) {
      closing = current.close().finally(() => { closing = undefined; });
      await closing;
    }
  }

  return {
    async capture(listing, read, signal) {
      captures++;
      clearTimeout(idle);
      try {
        signal.throwIfAborted();
        await closing;
        if (browser && !browser.connection.alive) await close();
        if (!browser) {
          starting ??= start().then(instance => { browser = instance; }).finally(() => { starting = undefined; });
          await starting;
        }
        signal.throwIfAborted();
        const deadline = AbortSignal.timeout(pageMs);
        try {
          return await capturePage(browser.connection, listing, read, AbortSignal.any([signal, deadline]));
        } catch (error) {
          if (deadline.aborted && ['AbortError', 'TimeoutError'].includes(error.name) && !signal.aborted) {
            throw new Error('The rankings did not finish loading in the capture window.');
          }
          throw error;
        }
      } finally {
        captures--;
        if (!captures) {
          idle = setTimeout(() => void close(), idleMs);
          idle.unref();
        }
      }
    },
    async close() {
      await starting?.catch(() => {});
      await close();
    },
  };
}
