import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { chains, telegramUrl, types } from '../lib/scrape';
import { hasPostingPermissions, permissionLinkKey, type GroupInfo } from '../lib/permissions';
import { telegramRowKey, type ResultRow } from '../lib/result-rows';
import { folderNames, type CollectionChange, type CollectionRow, type Folder } from '../lib/collections';

const databasePath = fileURLToPath(new URL('../.data/collections.sqlite', import.meta.url));

function asRow(value: unknown): ResultRow {
  if (!value || typeof value !== 'object') throw new Error('Invalid Telegram row.');
  const row = value as Omit<ResultRow, 'type'> & { type: string };
  const { chain, rank, pair, token, symbol, contract, marketCap, volume24h, type, name, audience, visibility } = row;
  const normalized = types.find(item => item.id === (type === 'unverified' ? 'other' : type))?.id;
  const url = telegramUrl(row.url);
  if (!url || !chains.some(item => item.id === chain) || !normalized ||
      !Number.isSafeInteger(rank) || rank < 1 || typeof pair !== 'string' || !pair ||
      [pair, token, symbol, contract, name, audience].some(field => typeof field !== 'string' || field.length > 4096) ||
      [marketCap, volume24h].some(field => field !== null && !Number.isFinite(field)) ||
      ![null, 'public', 'private', 'unknown'].includes(visibility)) {
    throw new Error('Invalid Telegram row.');
  }
  return { chain, rank, pair, token, symbol, contract, marketCap, volume24h, url, type: normalized, name, audience, visibility };
}

function changeFrom(input: unknown): CollectionChange {
  if (!input || typeof input !== 'object') throw new Error('Invalid collection request.');
  const data = input as CollectionChange;
  if (data.action === 'clear-trash') return data;
  if (data.action === 'clear-folder') {
    if (!Object.hasOwn(folderNames, data.folder) || data.confirm !== true) throw new Error('Confirm before clearing a folder.');
    return data;
  }
  if (!['move', 'add-all', 'import-saved', 'refresh-scanned'].includes(data.action) || !Array.isArray(data.rows) ||
      data.rows.length === 0 || data.rows.length > 12000) throw new Error('Choose rows to move.');
  const rows = data.rows.map(asRow);
  if (data.action === 'move') {
    if (!Object.hasOwn(folderNames, data.folder) ||
        (data.source !== undefined && !Object.hasOwn(folderNames, data.source))) throw new Error('Choose a valid folder.');
    return { action: 'move', folder: data.folder, source: data.source, bulk: data.bulk === true, rows };
  }
  if (data.action === 'add-all' && rows.some(row => row.type !== 'group')) {
    throw new Error('Add All accepts Telegram group rows.');
  }
  return { action: data.action, rows };
}

// upgrade older rows to use one record per telegram link -jedcx
function migrateLinkKeys(db: DatabaseSync) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const version = Number(db.prepare('PRAGMA user_version').get()?.user_version);
    if (version < 1) {
      const records = db.prepare(
        'SELECT folder, snapshot, changed_at FROM collection_rows ORDER BY changed_at DESC, row_key',
      ).all();
      const imported = db.prepare('SELECT row_key FROM imported_saved_rows').all();
      db.exec('DELETE FROM collection_rows; DELETE FROM imported_saved_rows;');
      const save = db.prepare('INSERT OR IGNORE INTO collection_rows VALUES (?, ?, ?, ?)');
      for (const record of records) {
        const row = asRow(JSON.parse(String(record.snapshot)));
        save.run(telegramRowKey(row), record.folder, JSON.stringify(row), record.changed_at);
      }
      const mark = db.prepare('INSERT OR IGNORE INTO imported_saved_rows VALUES (?)');
      for (const { row_key } of imported) {
        const key = String(row_key);
        mark.run(key.replace(/^(?:solana|bsc|ethereum):[^:]+:/, ''));
      }
      db.exec('PRAGMA user_version = 1');
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function openCollectionStore(path = databasePath) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path, { timeout: 5000 });
  db.exec(`
    CREATE TABLE IF NOT EXISTS collection_rows (
      row_key TEXT PRIMARY KEY,
      folder TEXT NOT NULL CHECK (folder IN ('added', 'saved', 'trash')),
      snapshot TEXT NOT NULL,
      changed_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS telegram_permissions (link_key TEXT PRIMARY KEY, info TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS imported_saved_rows (row_key TEXT PRIMARY KEY) STRICT;
  `);
  try {
    migrateLinkKeys(db);
  } catch (error) {
    db.close();
    throw error;
  }
  const select = db.prepare('SELECT folder, snapshot FROM collection_rows ORDER BY changed_at DESC, row_key');
  const selectRow = db.prepare('SELECT folder, snapshot FROM collection_rows WHERE row_key=?');
  const readPermissions = db.prepare('SELECT info FROM telegram_permissions WHERE link_key=?');
  const listPermissions = db.prepare('SELECT link_key, info FROM telegram_permissions');
  const writePermissions = db.prepare(`
    INSERT INTO telegram_permissions (link_key, info) VALUES (?, ?)
    ON CONFLICT(link_key) DO UPDATE SET info=excluded.info
  `);
  const move = db.prepare(`
    INSERT INTO collection_rows (row_key, folder, snapshot, changed_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(row_key) DO UPDATE SET folder=excluded.folder, snapshot=excluded.snapshot, changed_at=excluded.changed_at
    WHERE collection_rows.folder<>excluded.folder
  `);
  const refreshSnapshot = db.prepare(
    'UPDATE collection_rows SET snapshot=? WHERE row_key=? AND snapshot<>?',
  );
  const importRow = db.prepare(
    "INSERT INTO collection_rows (row_key, folder, snapshot, changed_at) VALUES (?, 'saved', ?, ?) ON CONFLICT(row_key) DO NOTHING",
  );
  const markImported = db.prepare('INSERT INTO imported_saved_rows (row_key) VALUES (?) ON CONFLICT(row_key) DO NOTHING');
  const clear = db.prepare('DELETE FROM collection_rows WHERE folder=?');

  function list(): CollectionRow[] {
    const permissions = new Map(listPermissions.all().map(record => [String(record.link_key), JSON.parse(String(record.info)) as GroupInfo]));
    return select.all().map(record => {
      const row = asRow(JSON.parse(String(record.snapshot)));
      const groupInfo = row.type === 'group' ? permissions.get(permissionLinkKey(row.url)) : undefined;
      return { ...row, groupInfo, folder: record.folder as Folder };
    });
  }

  return {
    list,
    permissionCandidates(folder: Folder, keys: string[]) {
      const links = new Map<string, string>();
      for (const key of keys) {
        const record = selectRow.get(key);
        if (record?.folder !== folder) continue;
        const row = asRow(JSON.parse(String(record.snapshot)));
        if (row.type !== 'group') continue;
        const link = permissionLinkKey(row.url);
        const info = readPermissions.get(link)?.info;
        if (!info || !hasPostingPermissions(JSON.parse(String(info)))) links.set(link, row.url);
      }
      return links;
    },
    savePermissions(checks: { id: string; groupInfo: GroupInfo }[]) {
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const { id, groupInfo } of checks) {
          if (!Object.keys(groupInfo).length) continue;
          const info = readPermissions.get(id)?.info;
          writePermissions.run(id, JSON.stringify({ ...(info ? JSON.parse(String(info)) : {}), ...groupInfo }));
        }
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    change(input: unknown) {
      const change = changeFrom(input);
      db.exec('BEGIN IMMEDIATE');
      try {
        let changed = 0;
        if (change.action === 'clear-trash' || change.action === 'clear-folder') {
          changed = Number(clear.run(change.action === 'clear-trash' ? 'trash' : change.folder).changes);
        } else {
          const unique = new Map(change.rows.map(row => [telegramRowKey(row), row]));
          const now = Date.now();
          for (const [key, row] of unique) {
            const snapshot = JSON.stringify(row);
            if (change.action === 'import-saved') {
              if (markImported.run(key).changes) changed += Number(importRow.run(key, snapshot, now).changes);
            // only refresh the details of a row already in a folder
            } else if (change.action === 'refresh-scanned') {
              changed += Number(refreshSnapshot.run(snapshot, key, snapshot).changes);
            } else {
              const folder = change.action === 'move' ? change.folder : 'added';
              const stored = selectRow.get(key);
              if ((change.action === 'add-all' || change.bulk) && stored?.folder === 'trash') continue;
              if (change.action === 'move' && change.source && stored?.folder !== change.source) continue;
              changed += Number(move.run(key, folder, stored?.snapshot ?? snapshot, now).changes);
            }
          }
        }
        const entries = list();
        db.exec('COMMIT');
        return { entries, changed };
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    close: () => db.close(),
  };
}


