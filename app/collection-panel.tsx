'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { folderNames, requestCollections, type CollectionChange, type CollectionRow, type Folder } from '@/lib/collections';
import { hasPostingPermissions, permissionLinkKey, postingBadges } from '@/lib/permissions';
import { nextSort, sortResultRows, telegramRowKey, uniqueLinks, type ResultRow, type ResultSort } from '@/lib/result-rows';
import { types, type LinkType } from '@/lib/scrape';
import { readSavedRows } from '@/lib/saved-links';
import { refreshPermissions, telegramSetupMessage, TelegramRequestError, type TelegramStatus } from '@/lib/telegram-api';
import { ResultTable } from './result-table';
import { PermissionFilters, defaultPermissionFilter, type PermissionFilter } from './permission-filters';
import { ArchiveDown, Bin, Duplicate, FolderMark, PairLink, Progress, SaveMark, SavedFolder, Success } from './scanner-icons';

const viewNames = { scanned: 'Scanned Results', temporary: 'Temporary Folder', ...folderNames };
type View = keyof typeof viewNames;
type Destination = Exclude<View, 'scanned'>;
type PermissionFolder = 'added' | 'saved';
const views = Object.keys(viewNames) as View[];
const allTypes = types.map(type => type.id);

const emptyFolder = {
  temporary: 'Use the folder icon or Move All to collect rows for this session.',
  added: 'Send rows to Added Folder to collect them here.',
  saved: 'Send rows to Saved Folder to keep them here.',
  trash: 'Removed rows appear here.',
};

const destinations: Destination[] = ['temporary', 'added', 'saved', 'trash'];
const actionIcons = { temporary: FolderMark, added: SavedFolder, saved: SaveMark, trash: Bin };
const bulkLabels = { temporary: 'Move All', added: 'Add All', saved: 'Save All', trash: 'Trash All' };
const setupError = { message: telegramSetupMessage, error: true };

function canCheck(view: View): view is PermissionFolder {
  return view === 'added' || view === 'saved';
}

function formatWait(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? hours + 'h ' + minutes % 60 + 'm ' + seconds % 60 + 's'
    : minutes ? minutes + 'm ' + seconds % 60 + 's' : seconds + 's';
}

export function CollectionPanel({ results, running, scanFinished, scanId, scanMessage, stopped, canClearScan, onClearScan, telegram, onTelegramChanged }: {
  results: ResultRow[];
  running: boolean;
  scanFinished: boolean;
  scanId: number;
  scanMessage: string;
  stopped: boolean;
  canClearScan: boolean;
  onClearScan: () => void;
  telegram: TelegramStatus;
  onTelegramChanged: (status: TelegramStatus) => void;
}) {
  const [selectedView, setView] = useState<{ view: View; scanId: number }>({ view: 'scanned', scanId });
  const [entries, setEntries] = useState<CollectionRow[]>([]);
  // temp membership lives in this tab. the sqlite folders are loaded separately
  const [temporary, setTemporary] = useState<Map<string, ResultRow>>(() => new Map());
  const [showTemporary, setShowTemporary] = useState({ added: false, saved: false });
  const [queries, setQueries] = useState<Partial<Record<View, string>>>({});
  const [filters, setFilters] = useState<Partial<Record<View, LinkType[]>>>({});
  const [permissionFilters, setPermissionFilters] = useState<Partial<Record<PermissionFolder, PermissionFilter>>>({});
  const [sort, setSort] = useState<ResultSort | null>(null);
  const [loading, setLoading] = useState(true);
  const [changing, setChanging] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [status, setStatus] = useState<{ message: string; error?: boolean }>();
  const [copied, setCopied] = useState('');
  const [confirmation, setConfirmation] = useState<{ message: string; run: () => void; danger?: boolean }>();
  const [clock, setClock] = useState(0);
  const [retryAt, setRetryAt] = useState(0);
  const [removed, setRemoved] = useState<{ scanId: number; keys: Set<string> }>({ scanId, keys: new Set() });
  const mutation = useRef(false);
  const syncedScan = useRef<number>(-1);
  const confirmDialog = useRef<HTMLDialogElement>(null);
  const checks = useRef(new Map<PermissionFolder, Set<string>>());
  const view = selectedView.scanId === scanId ? selectedView.view : 'scanned';
  const folders = useMemo(() => new Map(entries.map(row => [telegramRowKey(row), row.folder])), [entries]);
  const waiting = Math.max(0, Math.ceil((retryAt - clock) / 1000));

  const scanned = removed.scanId === scanId ? results.filter(row => !removed.keys.has(telegramRowKey(row))) : results;
  const current = view === 'scanned' ? scanned : view === 'temporary' ? [...temporary.values()] : entries.filter(row => row.folder === view);
  const selected = filters[view] ?? allTypes;
  const selectionIsAll = selected.length === allTypes.length;
  const search = (queries[view] ?? '').trim().toLowerCase();
  const showTemp = !canCheck(view) || showTemporary[view];
  const permissionFilter = canCheck(view) ? permissionFilters[view] ?? defaultPermissionFilter : defaultPermissionFilter;
  const counts = { scanned: scanned.length, temporary: temporary.size, added: 0, saved: 0, trash: 0 };
  for (const row of entries) counts[row.folder]++;

  const selectedRows = selectionIsAll ? current : current.filter(row => selected.includes(row.type));
  // skip trash and removed rows without changing what the export shows -jedcx
  const bulkRows = selectedRows.filter(row => {
    const key = telegramRowKey(row);
    return folders.get(key) !== 'trash' && (removed.scanId !== scanId || !removed.keys.has(key));
  });
  const matched = selectedRows.filter(row => {
    if (search && ![row.name, row.url, row.token, row.symbol, row.contract].some(value => value.toLowerCase().includes(search))) return false;
    if (!permissionFilter.badges.length) return true;
    if (row.type !== 'group') return false;
    const badges = new Set(postingBadges((row as CollectionRow).groupInfo).map(badge => badge.key));
    return permissionFilter.match === 'all' ? permissionFilter.badges.every(key => badges.has(key))
      : permissionFilter.badges.some(key => badges.has(key));
  });
  const visible = !sort && canCheck(view) && showTemp
    ? matched.sort((a, b) => Number(temporary.has(telegramRowKey(b))) - Number(temporary.has(telegramRowKey(a))))
    : sortResultRows(matched, sort);
  const links = uniqueLinks(visible);
  const waitingForScan = view === 'scanned' && running;
  const busy = loading || changing || refreshing || waitingForScan;
  const plan = canCheck(view) ? checks.current.get(view) : undefined;
  const candidates = canCheck(view) ? new Map(current.flatMap(row => {
    const link = permissionLinkKey(row.url);
    return row.type === 'group' && !hasPostingPermissions((row as CollectionRow).groupInfo) && !plan?.has(link)
      ? [[link, telegramRowKey(row)] as const] : [];
  })) : new Map<string, string>();

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const { entries } = await requestCollections(undefined, signal);
        if (signal.aborted) return;
        setEntries(entries);
        try {
          const previous = await readSavedRows();
          for (let i = 0; i < previous.length && !signal.aborted; i += 250) {
            const imported = await requestCollections({ action: 'import-saved', rows: previous.slice(i, i + 250) }, signal);
            if (!signal.aborted) setEntries(imported.entries);
          }
        } catch {
          if (!signal.aborted) setStatus({ message: 'Could not import old saved rows from this browser.', error: true });
        }
      } catch (error) {
        if (!signal.aborted) setStatus({ message: (error as Error).message, error: true });
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const now = Date.now();
    setClock(now);
    setRetryAt(telegram.retryAfter > 0 ? now + telegram.retryAfter * 1000 : 0);
  }, [telegram]);

  useEffect(() => {
    if (!retryAt) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setClock(now);
      if (now >= retryAt) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [retryAt]);

  function toggleType(type: LinkType) {
    const next = selectionIsAll ? [type]
      : selected.includes(type) ? selected.filter(item => item !== type) : [...selected, type];
    setFilters(previous => ({ ...previous, [view]: next.length ? next : allTypes }));
    setCopied('');
  }

  const change = useCallback(async (change: CollectionChange) => {
    if (loading || mutation.current) return;
    mutation.current = true;
    setChanging(true);
    if (change.action !== 'refresh-scanned') setStatus(undefined);
    try {
      const data = await requestCollections(change);
      setEntries(data.entries);
      if (change.action === 'move') {
        const { folder, rows, source, bulk } = change;
        const filed = source || bulk ? new Set(data.entries.filter(row => row.folder === folder).map(telegramRowKey)) : null;
        setRemoved(previous => {
          const keys = new Set(previous.scanId === scanId ? previous.keys : []);
          for (const row of rows) {
            const key = telegramRowKey(row);
            if (filed && !filed.has(key)) continue;
            if (folder === 'trash') keys.add(key);
            else keys.delete(key);
          }
          return { scanId, keys };
        });
        setStatus({ message: `${data.changed} ${data.changed === 1 ? 'row' : 'rows'} moved to ${folderNames[folder]}.` });
      }
      if (change.action === 'clear-folder') {
        if (canCheck(change.folder)) checks.current.delete(change.folder);
        setStatus({ message: folderNames[change.folder] + ' cleared.' });
      }
      if (change.action !== 'refresh-scanned') setCopied('');
    } catch (error) {
      const detail = (error as Error).message;
      setStatus({ message: change.action === 'refresh-scanned' ? 'Could not update saved rows. ' + detail : detail, error: true });
    } finally {
      mutation.current = false;
      setChanging(false);
    }
  }, [loading, scanId]);

  useEffect(() => {
    if (!scanFinished || !results.length || loading || changing || refreshing ||
        mutation.current || syncedScan.current === scanId) return;
    syncedScan.current = scanId;
    setTemporary(previous => {
      const next = new Map(previous);
      for (const row of results) {
        const key = telegramRowKey(row);
        if (next.has(key)) next.set(key, row);
      }
      return next;
    });
    void change({ action: 'refresh-scanned', rows: results });
  }, [scanFinished, results, loading, changing, refreshing, scanId, change]);

  function transfer(destination: Destination, rows: ResultRow[], bulk = false) {
    if (destination !== 'temporary') {
      const source = view === 'scanned' || view === 'temporary' ? undefined : view;
      void change({ action: 'move', folder: destination, rows, source, bulk });
      return;
    }
    const next = new Map(temporary);
    for (const row of rows) next.set(telegramRowKey(row), row);
    const added = next.size - temporary.size;
    setTemporary(next);
    setCopied('');
    setStatus({ message: `${added} ${added === 1 ? 'row' : 'rows'} added to Temporary Folder.` });
  }

  function prompt(message: string, run: () => void, danger = false) {
    setConfirmation({ message, run, danger });
    confirmDialog.current?.showModal();
  }

  function clear() {
    if (view === 'scanned') {
      setQueries(previous => ({ ...previous, scanned: '' }));
      setStatus(undefined);
      setCopied('');
      onClearScan();
      return;
    }
    const message = view === 'temporary' ? 'Clear all entries from Temporary Folder for this session.'
      : 'Permanently clear all entries from ' + viewNames[view] + '.';
    prompt(message, () => {
      if (view === 'temporary') {
        setTemporary(new Map());
        setStatus({ message: 'Temporary Folder cleared.' });
        setCopied('');
      } else {
        void change({ action: 'clear-folder', folder: view, confirm: true });
      }
    }, true);
  }

  // run small batches so a retry can pick up where the last call stopped
  async function checkPermissions() {
    if (!canCheck(view) || mutation.current || waiting) return;
    if (!telegram.configured) { setStatus(setupError); return; }
    const queue = [...candidates.values()];
    if (!queue.length) return;
    const attempted = plan ?? new Set<string>();
    checks.current.set(view, attempted);
    mutation.current = true;
    setRefreshing(true);
    let completed = 0;
    const updateProgress = () => setStatus({ message: `Checked ${completed} of ${queue.length} groups.` });
    updateProgress();
    try {
      for (let i = 0; i < queue.length; i += 5) {
        const response = await refreshPermissions(view, queue.slice(i, i + 5), AbortSignal.timeout(90000));
        setEntries(response.entries);
        response.completedLinks.forEach(link => attempted.add(link));
        completed += response.completedLinks.length;
        updateProgress();
        if (response.retryAfter > 0) {
          if (completed === queue.length) checks.current.delete(view);
          onTelegramChanged({ configured: true, retryAfter: response.retryAfter });
          return;
        }
        if (response.incomplete && completed < queue.length) {
          setStatus({ message: 'The check timed out. Select Continue Permissions Refresh to finish.', error: true });
          return;
        }
      }
      checks.current.delete(view);
    } catch (failure) {
      const error = failure as Error;
      if (error instanceof TelegramRequestError && error.status === 401) {
        onTelegramChanged({ configured: false, retryAfter: 0 });
        setStatus(setupError);
      } else {
        if (error instanceof TelegramRequestError && error.retryAfter > 0) {
          onTelegramChanged({ configured: true, retryAfter: error.retryAfter });
        }
        setStatus({ message: error.message, error: true });
      }
    } finally {
      mutation.current = false;
      setRefreshing(false);
    }
  }

  function exportText() {
    return links.map(link => link.url).join('\n') + '\n';
  }

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied(previous => previous === key ? '' : previous), 1800);
    } catch {
      const message = key === 'export' ? 'Could not access the clipboard. Use Download .txt to export the links.'
        : 'Could not access the clipboard. Copy the value shown in the table.';
      setStatus({ message, error: true });
    }
  }

  function downloadLinks() {
    const url = URL.createObjectURL(new Blob([exportText()], { type: 'text/plain;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = view === 'scanned' ? 'dexscreener-telegram-links.txt' : `dexscreener-telegram-${view}.txt`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
  }

  function actions(row: ResultRow) {
    const key = telegramRowKey(row);
    return <div className="row-actions">{destinations.filter(folder => folder !== view).map(folder => {
      const Icon = actionIcons[folder];
      const title = 'Transfer to ' + viewNames[folder];
      return <button key={folder} type="button" className={`quiet-button row-action ${folder}`}
        disabled={busy || (folder === 'temporary' ? temporary.has(key) : folders.get(key) === folder)}
        title={title} aria-label={title + ' · ' + (row.name || row.token || row.symbol || row.url)}
        onClick={() => transfer(folder, [row])}>
        <Icon size={15} aria-hidden="true" />
      </button>;
    })}</div>;
  }

  const activeEmpty = waitingForScan ? 'Looking up Telegram links…'
    : current.length ? 'No links match the selected filters.'
    : view === 'scanned' ? (results.length ? 'All entries from this scan were moved to Trash Bin.' : scanMessage)
    : loading ? 'Loading folder…' : emptyFolder[view];
  const bulkActions = view === 'trash' ? [] : destinations.filter(folder => folder !== view);
  const clearLabel = view === 'scanned' ? 'Clear Search' : view === 'temporary' ? 'Clear All'
    : view === 'trash' ? 'Clear Trash Bin' : 'Clear Folder';

  return (
    <section className="panel output" aria-labelledby="results-heading">
      <div className="workspace-nav" role="group" aria-label="Results and folders">
        {views.map(tab => <button type="button" key={tab} aria-pressed={tab === view} onClick={() => {
          setView({ view: tab, scanId });
          setCopied('');
          setStatus(undefined);
        }}>{viewNames[tab]} <span className="workspace-count">{counts[tab]}</span></button>)}
      </div>
      <div className="panel-head output-head">
        <div>
          <div className="workspace-heading">
            <h2 id="results-heading">{viewNames[view]}</h2>
            {view !== 'scanned' && <span className="type-label folder-note">{view === 'temporary' ? 'clears next session' : 'stored permanently'}</span>}
          </div>
          <p aria-live="polite">{visible.length} {visible.length === 1 ? 'row' : 'rows'} shown · {links.length} unique Telegram {links.length === 1 ? 'link' : 'links'}{view === 'scanned' && stopped ? ' · Run stopped' : ''}</p>
        </div>
        <div className="export-buttons">
          {canCheck(view) && <button type="button" className="quiet-button export"
            disabled={busy || waiting > 0 || (telegram.configured && !candidates.size)}
            onClick={() => void checkPermissions()}>{refreshing ? 'Refreshing Permissions…' : plan || waiting ? 'Continue Permissions Refresh' : 'Refresh Permissions'}</button>}
          <button type="button" className="quiet-button export" disabled={!links.length || waitingForScan} onClick={() => void copy(exportText(), 'export')}>
            {copied === 'export' ? <Success size={15} /> : <Duplicate size={15} />}{copied === 'export' ? 'Copied' : 'Copy Links'}
          </button>
          <button type="button" className="quiet-button export" disabled={!links.length || waitingForScan} onClick={downloadLinks}>
            <ArchiveDown size={15} />Download .txt
          </button>
          <button type="button" className={`quiet-button export ${view !== 'scanned' ? 'danger' : ''}`}
            disabled={busy || (view === 'scanned' ? !canClearScan : !counts[view])} onClick={clear}>
            {view !== 'scanned' && <Bin size={15} />}{clearLabel}
          </button>
        </div>
      </div>
      <div className="workspace-filters workspace-tools">
        <input type="search" className="folder-query" aria-label={`Search ${viewNames[view]}`}
          placeholder="Find a Telegram link or token" value={queries[view] ?? ''} onChange={event => {
            setQueries(previous => ({ ...previous, [view]: event.target.value }));
            setCopied('');
          }} />
        {bulkActions.length > 0 && <div className="export-buttons" role="group" aria-label="Transfer all entries">
          {bulkActions.map(folder => {
            const Icon = actionIcons[folder];
            return <button type="button" className={`quiet-button export ${folder === 'trash' ? 'danger' : ''}`} key={folder}
              disabled={busy || !bulkRows.some(row => folder === 'temporary'
                ? !temporary.has(telegramRowKey(row)) : folders.get(telegramRowKey(row)) !== folder)}
              onClick={() => prompt(
                `Transfer ${bulkRows.length} ${bulkRows.length === 1 ? 'entry' : 'entries'} to ${viewNames[folder]}? Uses the Telegram type selection and skips removed entries.`,
                () => transfer(folder, bulkRows, true), folder === 'trash')}>
              <Icon size={15} />{bulkLabels[folder]}
            </button>;
          })}
        </div>}
      </div>
      {canCheck(view) && <PermissionFilters key={view} filter={permissionFilter}
        onChange={filter => setPermissionFilters(previous => ({ ...previous, [view]: filter }))} />}
      <div className="workspace-filters">
        <div className="chip-list" role="group" aria-label="Telegram link types">
          <button type="button" className={'chip' + (selectionIsAll ? ' selected' : '')}
            aria-pressed={selectionIsAll} onClick={() => {
              setFilters(previous => ({ ...previous, [view]: allTypes }));
              setCopied('');
            }}>All</button>
          {types.map(type => <button type="button" key={type.id}
            className={'chip' + (!selectionIsAll && selected.includes(type.id) ? ' selected' : '')}
            aria-pressed={!selectionIsAll && selected.includes(type.id)} onClick={() => toggleType(type.id)}>{type.name}</button>)}
        </div>
        {canCheck(view) && <label className="temporary-switch">
          Temporary <input type="checkbox" role="switch" checked={showTemporary[view]}
            onChange={event => setShowTemporary(previous => ({ ...previous, [view]: event.target.checked }))} />
        </label>}
      </div>
      {canCheck(view) && waiting > 0 && <p className="save-feedback" role="status">Paused checks, continue in {formatWait(waiting)}.</p>}
      <p className={'save-feedback' + (status?.error ? ' save-error' : '')} role="status">{status?.message}</p>
      {visible.length > 0 && !waitingForScan
        ? <ResultTable rows={visible} sort={sort} onSort={column => {
          setSort(previous => nextSort(column, previous));
          setCopied('');
        }} folders={folders} temporary={temporary} showTemporary={showTemp} showPermissions={canCheck(view)}
          copied={copied} onCopy={copy} actions={actions} />
        : <div className="empty">
          {waitingForScan ? <Progress size={25} className="spinner" /> : <PairLink size={25} />}
          <p>{activeEmpty}</p>
        </div>}
      <dialog ref={confirmDialog} className="ranking-dialog confirm-dialog" aria-labelledby="collection-confirm-title"
        aria-describedby="collection-confirm-message" onClose={() => setConfirmation(undefined)}>
        <form method="dialog" onSubmit={event => {
          if ((event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'confirm') confirmation?.run();
        }}>
          <h2 id="collection-confirm-title">Are you sure?</h2>
          <p id="collection-confirm-message">{confirmation?.message}</p>
          <div className="action-buttons">
            <button type="submit" className="quiet-button" value="cancel" autoFocus>No</button>
            <button type="submit" className={confirmation?.danger ? 'quiet-button danger' : 'primary-button'} value="confirm">Yes</button>
          </div>
        </form>
      </dialog>
    </section>
  );
}


