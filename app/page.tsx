'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Alert, ArchiveUp, Caret, Inspect, PairLink, Scanner, Stop, chainMarks } from './scanner-icons';
import { chains, lookupRankedPairs, parseListing, telegramKey, parallel, type Chain, type PageResult, type Result, type TelegramDetails } from '@/lib/scrape';
import { readSavedFiles } from '@/lib/saved-rankings';
import { exampleListings, type Listings } from '@/lib/ranking-filters';
import { telegramRowKey, uniqueLinks, type ResultRow } from '@/lib/result-rows';
import { RankingDialog } from './ranking-dialog';
import { CollectionPanel } from './collection-panel';
import { TelegramAccount } from './telegram-account';
import { requestTelegram, type TelegramStatus } from '@/lib/telegram-api';

type Inputs = Record<Chain, { url: string; limit: number }>;
type SavedFiles = Partial<Record<Chain, File[]>>;
type RowState = { checked: number; label?: string; error?: boolean; blockedUrl?: string };
type RunState = Partial<Record<Chain, RowState>>;
type ListingError = { message: string; invalidInput?: boolean };
type Phase = 'idle' | 'scanning' | 'classifying' | 'done' | 'canceled';
const defaultInputs: Inputs = {
  solana: { url: exampleListings.solana, limit: 100 },
  bsc: { url: exampleListings.bsc, limit: 100 },
  ethereum: { url: exampleListings.ethereum, limit: 100 },
};
const unknownTelegram: TelegramDetails = { type: 'other', name: '', audience: '', visibility: null };

// avoid counting the same file twice when adding to an import
function savedFileKey(file: File) {
  return JSON.stringify([file.name, file.size, file.lastModified]);
}

// keep access errors separate so the row can link to the exact page that failed -jedcx
class ListingAccessError extends Error {}
// the browser can look up saved pairs if the local route is missing -jedcx
class ScrapeRouteUnavailableError extends Error {}

async function requestApi<T>(body: Record<string, unknown>, signal: AbortSignal): Promise<T> {
  const response = await fetch('/api/scrape', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
  });
  const result = await response.json().catch(() => null) as (T & { error?: string; code?: string }) | null;
  if (!response.ok || !result) {
    const message = result?.error ?? 'The server did not return results. Try again.';
    if (result?.code === 'listing-blocked') throw new ListingAccessError(message);
    if (response.status === 404 || response.status === 405) throw new ScrapeRouteUnavailableError(message);
    throw new Error(message);
  }
  return result;
}

export default function Page() {
  const [telegram, setTelegram] = useState<TelegramStatus>({ configured: false, retryAfter: 0 });
  const accountChanged = useCallback((configured: boolean) => setTelegram({ configured, retryAfter: 0 }), []);
  const [inputs, setInputs] = useState<Inputs>(defaultInputs);
  const [savedFiles, setSavedFiles] = useState<SavedFiles>({});
  // show the backup panel on load and let the user close it -jedcx
  const [showImport, setShowImport] = useState(true);
  const [listingErrors, setListingErrors] = useState<Partial<Record<Chain, ListingError>>>({});
  const [chainStatus, setChainStatus] = useState<RunState>({});
  const [results, setResults] = useState<ResultRow[]>([]);
  const [scanId, setScanId] = useState(0);
  const [phase, setPhase] = useState<Phase>('idle');
  const [classified, setClassified] = useState(0);
  const [notice, setNotice] = useState('');
  const controller = useRef<AbortController | null>(null);
  const clearSavedDialog = useRef<HTMLDialogElement>(null);
  const [clearSavedChain, setClearSavedChain] = useState<Chain>();
  const errorTimers = useRef(new Map<Chain, ReturnType<typeof setTimeout>>());
  const running = phase === 'scanning' || phase === 'classifying';
  const uniqueCount = uniqueLinks(results).length;
  const rowsChecked = Object.values(chainStatus).reduce((sum, state) => sum + (state?.checked ?? 0), 0);
  const hasSavedPages = Object.values(savedFiles).some(files => files?.length);

  useEffect(() => {
    const controller = new AbortController();
    void requestTelegram<TelegramStatus>('/api/telegram', undefined, controller.signal)
      .then(status => { if (!controller.signal.aborted) setTelegram(status); }).catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const timers = errorTimers.current;
    return () => {
      timers.forEach(timer => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  function setListingError(chain: Chain, error?: ListingError) {
    clearTimeout(errorTimers.current.get(chain));
    errorTimers.current.delete(chain);
    setListingErrors(previous => ({ ...previous, [chain]: error }));
    if (error) {
      errorTimers.current.set(chain, setTimeout(() => {
        errorTimers.current.delete(chain);
        setListingErrors(previous => ({ ...previous, [chain]: undefined }));
      }, 4000));
    }
  }

  function clearListingErrors() {
    errorTimers.current.forEach(timer => clearTimeout(timer));
    errorTimers.current.clear();
    setListingErrors({});
  }

  function changeInput(chain: Chain, change: Partial<Inputs[Chain]>) {
    setInputs(previous => ({ ...previous, [chain]: { ...previous[chain], ...change } }));
    if (change.url !== undefined && change.url !== inputs[chain].url) {
      setListingError(chain);
      setChainStatus(previous => ({ ...previous, [chain]: undefined }));
    }
  }

  function applyListings(urls: Listings) {
    setInputs({
      solana: { ...inputs.solana, url: urls.solana },
      bsc: { ...inputs.bsc, url: urls.bsc },
      ethereum: { ...inputs.ethereum, url: urls.ethereum },
    });
    clearListingErrors();
    setChainStatus({});
    setNotice('');
  }

  function selectFiles(chain: Chain, selection: FileList | null) {
    const files = Array.from(selection ?? []);
    if (!files.length) return;
    const combined = new Map((savedFiles[chain] ?? []).map(file => [savedFileKey(file), file]));
    for (const file of files) combined.set(savedFileKey(file), file);
    if (combined.size > 5 || files.some(file => !/\.html?$/i.test(file.name))) {
      setNotice('Choose up to five .html or .htm ranking pages per chain in total.');
      return;
    }
    setSavedFiles(previous => ({ ...previous, [chain]: [...combined.values()] }));
    setNotice('');
  }

  function confirmClearSavedPages(chain?: Chain) {
    setClearSavedChain(chain);
    clearSavedDialog.current?.showModal();
  }

  function importListing(chain: Chain) {
    try {
      return parseListing(inputs[chain].url, chain, true).href;
    } catch {
      return null;
    }
  }

  function updateChain(chain: Chain, status: RowState) {
    setChainStatus(previous => ({
      ...previous,
      [chain]: status.error ? { checked: status.checked, error: true, blockedUrl: status.blockedUrl } : status,
    }));
    if (status.error && status.label) setListingError(chain, { message: status.label });
  }

  // the button used decides whether to read urls or saved pages -jedcx
  async function scrape(source: 'listing' | 'saved') {
    if (controller.current) return;
    clearListingErrors();
    let invalidInput = false;
    const queue: { chain: Chain; url: string | null; limit: number; files: File[] }[] = [];
    for (const { id } of chains) {
      if (source === 'saved') {
        const files = savedFiles[id] ?? [];
        if (files.length) queue.push({ chain: id, url: null, limit: files.length * 100, files });
        continue;
      }
      const input = inputs[id];
      if (!input.url.trim()) continue;
      try {
        queue.push({ chain: id, url: parseListing(input.url, id, true).href, limit: input.limit, files: [] });
      } catch (error) {
        invalidInput = true;
        setListingError(id, { message: (error as Error).message, invalidInput: true });
      }
    }
    if (invalidInput) return;
    if (!queue.length) {
      setNotice(source === 'saved' ? 'Choose at least one saved ranking page.' : 'Add at least one DEX Screener URL.');
      return;
    }

    const active = new AbortController();
    controller.current = active;
    const { signal } = active;
    setNotice('');
    setScanId(previous => previous + 1);
    setResults([]);
    setClassified(0);
    setChainStatus({});
    setPhase('scanning');

    try {
      const chainLinks = await Promise.all(queue.map(async ({ chain, url, limit, files }) => {
        const gathered: Result[] = [];
        const visited = new Set<string>();
        let next: string | null = url;
        let missing = 0;
        let checked = 0;
        // the local server loads ranking pages for a url scan -jedcx
        updateChain(chain, { checked, label: files.length ? 'Reading saved rankings…' : 'Loading ranking pages…' });
        try {
          if (files.length) {
            const ranked = await readSavedFiles(files, chain, limit, signal);
            for (let offset = 0; offset < ranked.length; offset += 100) {
              signal.throwIfAborted();
              const batch = ranked.slice(offset, offset + 100);
              let data: PageResult;
              try {
                data = await requestApi({ action: 'pairs', chain, ranked: batch }, signal);
              } catch (error) {
                signal.throwIfAborted();
                if (!(error instanceof TypeError || error instanceof ScrapeRouteUnavailableError)) throw error;
                data = await lookupRankedPairs(batch, chain, signal);
              }
              gathered.push(...data.links);
              checked += data.checked;
              missing += data.missing;
              if (!signal.aborted) updateChain(chain, { checked, label: `Checked ${checked} of ${ranked.length} imported pairs…` });
            }
            if (!signal.aborted) updateChain(chain, {
              checked,
              label: `${checked} of ${ranked.length} imported pairs checked`
                + (ranked.length < limit ? ` · Top ${limit} selected` : '')
                + (missing ? ` · ${missing} lookups unavailable` : ''),
              error: missing > 0,
            });
            return gathered;
          }
          for (let page = 0; page < limit / 100 && next; page++) {
            if (visited.has(next)) throw new Error('DEX Screener repeated a results page.');
            visited.add(next);
            const data: PageResult = await requestApi({ action: 'scan', chain, url: next }, signal);
            if (signal.aborted) return gathered;
            gathered.push(...data.links.filter(link => link.rank <= limit));
            checked += data.checked;
            missing += data.missing;
            next = data.next;
            updateChain(chain, { checked, label: `${checked} pairs checked` });
          }
          if (!signal.aborted) updateChain(chain, {
            checked, label: missing ? `${missing} pair lookups unavailable` : undefined, error: missing > 0,
          });
        } catch (error) {
          if (!signal.aborted) {
            // keep capture errors with the chain that failed -jedcx
            updateChain(chain, {
              checked,
              label: (error as Error).message,
              error: true,
              blockedUrl: error instanceof ListingAccessError ? next ?? undefined : undefined,
            });
          }
        }
        return gathered;
      }));
      if (signal.aborted) return;

      // keep one result per telegram link before loading the previews
      const distinct = new Map<string, Result>();
      for (const link of chainLinks.flat()) {
        const key = telegramRowKey(link);
        distinct.set(key, link);
      }
      const links = Array.from(distinct.values());
      setResults(links.map(link => ({ ...link, ...unknownTelegram })));
      if (!links.length) { setPhase('done'); return; }

      setPhase('classifying');
      const batchSize = 12;
      const batches = Array.from({ length: Math.ceil(links.length / batchSize) }, (_, index) => links.slice(index * batchSize, (index + 1) * batchSize));
      const categorized = await parallel(batches, 2, async batch => {
        let details: TelegramDetails[] = [];
        if (!signal.aborted) {
          try {
            const payload = await requestApi<{ details: TelegramDetails[] }>({ action: 'classify', urls: batch.map(link => link.url) }, signal);
            details = payload.details ?? [];
          } catch {
            // preserve links from a failed preview request under other.
          }
        }
        if (!signal.aborted) setClassified(previous => previous + batch.length);
        return batch.map((link, index) => [telegramKey(link.url), details[index] ?? unknownTelegram] as const);
      });
      if (!signal.aborted) {
        const metadata = new Map(categorized.flat());
        setResults(links.map(link => ({ ...link, ...(metadata.get(telegramKey(link.url)) ?? unknownTelegram) })));
        setPhase('done');
      }
    } finally {
      if (controller.current === active) controller.current = null;
    }
  }

  function cancel() {
    controller.current?.abort();
    controller.current = null;
    setPhase('canceled');
  }

  function scanButton(source: 'listing' | 'saved') {
    return running
      ? <button className="quiet-button cancel" type="button" onClick={cancel}><Stop size={15} aria-hidden="true" />Stop</button>
      : <button type={source === 'listing' ? 'submit' : 'button'} form={source === 'listing' ? 'scan-form' : undefined}
        className="primary-button" disabled={source === 'saved' && !hasSavedPages}
        onClick={source === 'saved' ? () => void scrape('saved') : undefined}><Inspect size={17} aria-hidden="true" />Scrape Links</button>;
  }

  return (
    <main className="shell">
      <header className="intro">
        <div className="app-mark" aria-hidden="true"><Scanner size={24} strokeWidth={2.1} /></div>
        <div className="intro-brand">
          <h1>DEX tokens TG Scanner <span className="byline">by jedcx <img className="jedcx-logo" src="/jedcx-logo.png" alt="" width="52" height="52" /></span></h1>
          <p>Find Telegram links in filtered DEX Screener rankings.</p>
        </div>
        <TelegramAccount configured={telegram.configured} onAccountChanged={accountChanged} />
      </header>

      {/* the url boxes can hold either plain or filtered rankings -jedcx */}
      <section className="panel settings" aria-labelledby="listings-heading">
        <div className="panel-head">
          <div>
            <h2 id="listings-heading">DEX Screener Listings</h2>
            <p>Set your volume limits and other ranking filters, or paste a listing URL. Scrape Links captures the ranking pages for you.</p>
          </div>
          <div className="action-buttons">
            <RankingDialog urls={{ solana: inputs.solana.url, bsc: inputs.bsc.url, ethereum: inputs.ethereum.url }} apply={applyListings} disabled={running} />
            {scanButton('listing')}
          </div>
        </div>
        <form id="scan-form" onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          void scrape('listing');
        }} noValidate>
        <div className="listing-section">
          <div className="entry-labels" aria-hidden="true"><span>Chain</span><span>Listing URL</span><span>Scan limit</span></div>
          {chains.map(({ id, name, ticker }) => {
            const ChainMark = chainMarks[id];
            const error = listingErrors[id];
            const status = chainStatus[id];
            const statusText = status?.label ?? (status && (!status.error || status.checked > 0) ? `${status.checked} pairs checked` : '');
            return <div key={id} className="entry-wrap">
              <div className="entry">
                <label className="chain-label" htmlFor={id + '-url'}>
                  <span className="chain-icon"><ChainMark size={18} /></span>
                  <span>{name}<small>{ticker}</small></span>
                </label>
                <div className={'input-shell' + (error?.invalidInput ? ' invalid' : '')}>
                  <PairLink size={16} aria-hidden="true" />
                  <input type="url" inputMode="url" spellCheck={false} autoCapitalize="none" autoComplete="off"
                    id={id + '-url'} aria-label={name + ' listing URL'}
                    aria-invalid={Boolean(error?.invalidInput)} aria-describedby={error ? id + '-state' : undefined}
                    placeholder={exampleListings[id]} value={inputs[id].url} disabled={running}
                    onChange={event => changeInput(id, { url: event.target.value })} />
                </div>
                <div className="select-shell">
                  <select aria-label={name + ' scan limit'} value={inputs[id].limit} disabled={running}
                    onChange={event => changeInput(id, { limit: Number(event.target.value) })}>
                    {[100, 200, 300, 400, 500].map(limit => <option key={limit} value={limit}>Top {limit}</option>)}
                  </select>
                  <Caret size={15} aria-hidden="true" />
                </div>
              </div>
              {(error || statusText) && (
                <p id={id + '-state'} className={'row-status' + (error ? ' row-error' : '')} role={error ? 'alert' : undefined}>
                  {error?.message ?? statusText}
                </p>
              )}
              {status?.blockedUrl && (
                <p className="row-status"><a href={status.blockedUrl} target="_blank" rel="noreferrer">Check this listing in your browser</a></p>
              )}
            </div>;
          })}
        </div>
        </form>
        {/* saved rankings are an optional, separate input -jedcx */}
        <details className="import-panel" open={showImport} onToggle={event => setShowImport(event.currentTarget.open)}>
          <summary><ArchiveUp size={17} aria-hidden="true" /> Import Saved Rankings <small>(backup-method, optional)</small> <Caret size={15} aria-hidden="true" /></summary>
          <div className="import-body">
            <p>Open the filtered listings in Chrome and save each results page with <kbd>Ctrl+S</kbd> as <strong>Webpage, HTML Only</strong>. Upload one page for every 100 pairs you want to scan, up to five pages per chain.</p>
            {chains.map(({ id, name, ticker }) => {
              const listing = importListing(id);
              const files = savedFiles[id] ?? [];
              return (
                <div className="import-row" key={id}>
                  {listing ? <a href={listing} target="_blank" rel="noreferrer">Open {ticker} listing</a> : <span>{ticker} listing</span>}
                  <input type="file" accept=".html,.htm,text/html" multiple
                    aria-label={'Saved ' + name + ' ranking pages'} disabled={running}
                    onChange={event => { selectFiles(id, event.currentTarget.files); event.currentTarget.value = ''; }} />
                  <span aria-live="polite">{files.length ? `${files.length} ${files.length === 1 ? 'page' : 'pages'} · Top ${files.length * 100}` : 'No files selected'}</span>
                  {files.length > 0 && <button type="button" className="quiet-button" disabled={running}
                    aria-label={'Clear saved ' + name + ' pages'}
                    onClick={() => confirmClearSavedPages(id)}>Clear</button>}
                </div>
              );
            })}
            <div className="action-buttons import-actions">
              <button type="button" className="quiet-button" disabled={running || !hasSavedPages}
                onClick={() => confirmClearSavedPages()}>Clear Saved Pages</button>
              {scanButton('saved')}
            </div>
          </div>
        </details>
        {running && <div className="form-footer">
          <p aria-live="polite">
            {phase === 'scanning' ? `Scanning listings · ${rowsChecked} pairs checked` : `Checking Telegram previews · ${classified} of ${uniqueCount}`}
          </p>
        </div>}
      </section>
      <dialog ref={clearSavedDialog} className="ranking-dialog confirm-dialog" aria-labelledby="clear-saved-pages-title"
        aria-describedby="clear-saved-pages-description">
        <form method="dialog" onSubmit={event => {
          if ((event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') !== 'clear' || running) return;
          const chain = clearSavedChain;
          setSavedFiles(previous => chain ? { ...previous, [chain]: undefined } : {});
          setNotice('');
        }}>
          <h2 id="clear-saved-pages-title">Clear Saved Pages?</h2>
          <p id="clear-saved-pages-description">
            {clearSavedChain ? 'Clear the selected ' + chains.find(chain => chain.id === clearSavedChain)?.name + ' HTML pages?'
              : 'Clear the selected HTML pages for all chains?'}
          </p>
          <div className="action-buttons">
            <button type="submit" className="quiet-button" value="cancel" autoFocus>No</button>
            <button type="submit" className="quiet-button danger" value="clear">Yes</button>
          </div>
        </form>
      </dialog>

      {notice && <div className="notice" role="status"><Alert size={17} aria-hidden="true" />{notice}</div>}

      <CollectionPanel scanFinished={phase === 'done'} telegram={telegram} onTelegramChanged={setTelegram} canClearScan={phase !== 'idle' || !!notice} onClearScan={() => {
        setResults([]);
        setScanId(previous => previous + 1);
        setPhase('idle');
        setChainStatus({});
        setNotice('');
        clearListingErrors();
      }} results={results} running={running} scanId={scanId} stopped={phase === 'canceled'}
        scanMessage={phase === 'idle' ? 'Your Telegram links will appear here.'
          : phase === 'canceled' ? 'The scrape was stopped.'
          : Object.values(chainStatus).some(state => state?.error) ? 'Some listings could not be checked.'
          : 'No Telegram links were found in the checked pairs.'} />
    </main>
  );
}


