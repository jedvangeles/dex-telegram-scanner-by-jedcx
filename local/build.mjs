import { copyFile, cp, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dependencies = process.env.DEX_BUILD_DEPENDENCIES || project;
const require = createRequire(resolve(dependencies, 'package.json'));
const { build } = require('esbuild');
const web = resolve(project, 'local/web');
const options = { absWorkingDir: project, nodePaths: [resolve(dependencies, 'node_modules')], bundle: true };

// build the browser files and the server modules used by the zip
await mkdir(resolve(web, 'assets'), { recursive: true });
await Promise.all([
  build({
    ...options,
    entryPoints: ['local/main.tsx'],
    outfile: resolve(web, 'assets/main.js'),
    platform: 'browser',
    format: 'esm',
    target: 'chrome120',
    jsx: 'automatic',
    minify: true,
    legalComments: 'eof',
    external: ['/fonts/*'],
    define: { 'process.env.NODE_ENV': '"production"' },
  }),
  build({
    ...options,
    // use the local handler so listing scans can open the browser -jedcx
    entryPoints: ['local/scrape-handler.ts'],
    outfile: resolve(project, 'local/scrape-api.mjs'),
    platform: 'node',
    format: 'esm',
    target: 'node24',
  }),
  build({
    ...options,
    entryPoints: ['local/collection-store.ts'],
    outfile: resolve(project, 'local/collection-store.mjs'),
    platform: 'node',
    format: 'esm',
    target: 'node24',
  }),
  build({
    ...options,
    entryPoints: ['local/telegram/index.mjs'],
    outfile: resolve(project, 'local/telegram-api.cjs'),
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    minify: true,
    legalComments: 'eof',
  }),
  copyFile(resolve(project, 'local/index.html'), resolve(web, 'index.html')),
  copyFile(resolve(project, 'public/favicon.svg'), resolve(web, 'favicon.svg')),
  copyFile(resolve(project, 'public/jedcx-logo.png'), resolve(web, 'jedcx-logo.png')),
  cp(resolve(project, 'public/fonts'), resolve(web, 'fonts'), { recursive: true }),
]);
console.log('Browser assets and local API built.');


