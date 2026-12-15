// Keep the existing servers on localhost. Only the password gate faces Railway.
import { spawn } from 'node:child_process';
import { createHash, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer, request } from 'node:http';

const { APP_PASSWORD: password, PORT, APP_DOMAIN, RAILWAY_PUBLIC_DOMAIN } = process.env;
if (!/^[!-~]{24,128}$/.test(password || '')) throw Error('Set APP_PASSWORD to 24-128 printable ASCII characters without spaces.');
const host = (APP_DOMAIN || RAILWAY_PUBLIC_DOMAIN || '').trim().toLowerCase();
if (host && !/^[a-z0-9.-]+$/.test(host)) throw Error('Use a bare hostname for APP_DOMAIN.');
if (process.env.RAILWAY_VOLUME_MOUNT_PATH !== '/app/.data') throw Error('Mount a Railway volume at /app/.data first.');
const port = Number(PORT || 8080);
const inner = port === 8791 ? 8792 : 8791;
const local = '127.0.0.1:' + inner;
const dex = existsSync('local/server.mjs');
const hash = value => createHash('sha256').update(value).digest();
const expected = hash('Basic ' + Buffer.from('jedcx:' + password).toString('base64'));
const child = spawn(process.execPath, [dex ? 'local/server.mjs' : 'server.mjs'], {
  stdio: 'inherit', env: { HOME: process.env.HOME, PATH: process.env.PATH, PORT: String(inner),
    DISPLAY: process.env.DISPLAY, XAUTHORITY: process.env.XAUTHORITY }
});
child.on('exit', code => process.exit(code || 1));
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => child.kill(signal));

const server = createServer((req, res) => {
  const reply = (status, body) => { res.writeHead(status); res.end(body); };
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const headers = req.headers;
  if (!host || headers.host?.toLowerCase() !== host) return reply(403, 'Check APP_DOMAIN in Railway.');
  if (headers['x-forwarded-proto'] !== 'https') return reply(403, 'Use HTTPS.');
  if (!timingSafeEqual(hash(headers.authorization || ''), expected)) {
    res.setHeader('WWW-Authenticate', 'Basic realm="Private dashboard"');
    return reply(401, 'Login required.');
  }
  if (!['GET','POST'].includes(req.method) || !/^\/(?!\/)/.test(req.url)) return reply(405, 'Unsupported request');
  if ((req.method === 'POST' || headers.origin) && headers.origin !== 'https://' + host) return reply(403, 'Wrong origin.');
  const pass = { host: local };
  if (headers.origin) pass.origin = 'http://' + local;
  for (const name of ['content-type','content-length','accept']) if (headers[name]) pass[name] = headers[name];
  const upstream = request({ hostname: '127.0.0.1', port: inner, method: req.method, path: req.url, headers: pass }, response => {
    res.writeHead(response.statusCode, {...response.headers, 'cache-control':'no-store'});
    response.pipe(res);
  });
  upstream.on('error', () => res.headersSent ? res.destroy() : reply(503,'Local service unavailable.'));
  res.on('close', () => upstream.destroy());
  req.pipe(upstream);
});
server.listen(port, '0.0.0.0', () => console.log('Private dashboard on port',port,host || 'Set APP_DOMAIN after generating the domain.'));
