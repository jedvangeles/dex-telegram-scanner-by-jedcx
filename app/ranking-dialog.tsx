'use client';

import { useRef, useState, type FormEvent } from 'react';
import { Caret, Filters } from './scanner-icons';
import { chains, type Chain } from '@/lib/scrape';
import { exampleListings, initialRankingListings, rankingRanges, rankingValidation, updateRankingListing, type Listings } from '@/lib/ranking-filters';

// edit the listing urls here before starting a scan
export function RankingDialog({ urls, apply, disabled }: {
  urls: Listings;
  apply: (listings: Listings) => void;
  disabled: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [chain, setChain] = useState<Chain>('solana');
  const [listings, setListings] = useState<Listings>(exampleListings);
  const [error, setError] = useState('');
  const query = new URL(listings[chain]).searchParams;
  const order = query.get('order') ?? '';

  function open() {
    setListings(initialRankingListings(urls));
    setChain('solana');
    setError('');
    dialog.current?.showModal();
  }

  function change(key: string, value: string) {
    setListings(previous => ({ ...previous, [chain]: updateRankingListing(previous[chain], chain, key, value) }));
    setError('');
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    for (const entry of chains) {
      const invalid = rankingValidation(listings[entry.id], entry.id);
      if (invalid) {
        setChain(entry.id);
        setError(entry.name + ' — ' + invalid);
        return;
      }
    }
    apply(listings);
    dialog.current?.close();
  }

  return (
    <>
      <button type="button" className="quiet-button" onClick={open} disabled={disabled}>Ranking Filters</button>
      <dialog className="ranking-dialog" ref={dialog} aria-labelledby="ranking-dialog-title">
        <form className="ranking-form" onSubmit={submit}>
          <div className="ranking-head">
            <div className="filter-title"><Filters size={18} aria-hidden="true" /><h2 id="ranking-dialog-title">DEX Screener ranking filters</h2></div>
            <p>Choose a chain and set its filters. Any uses the listing’s default for that setting.</p>
          </div>
          <div className="chip-list ranking-chains" role="group" aria-label="Chain to edit">
            {chains.map(entry => (
              <button key={entry.id} type="button" className={'chip' + (chain === entry.id ? ' selected' : '')}
                aria-pressed={chain === entry.id} onClick={() => setChain(entry.id)}>{entry.name}</button>
            ))}
          </div>
          <div className="ranking-body">
            {/* blank settings show any and stay out of the url -jedcx */}
            <div className="ranking-sort">
              <label htmlFor="ranking-field">Rank by
                <input id="ranking-field" list="ranking-fields" placeholder="Any" value={query.get('rankBy') ?? ''} onChange={event => change('rankBy', event.target.value)} />
              </label>
              <datalist id="ranking-fields"><option value="volume" /><option value="liquidity" /><option value="marketCap" /><option value="txns" /></datalist>
              <label htmlFor="ranking-order">Sort order
                <span className="select-shell"><select id="ranking-order" value={order} onChange={event => change('order', event.target.value)}>
                  <option value="">Any</option>
                  <option value="desc">Highest first</option>
                  <option value="asc">Lowest first</option>
                  {order && order !== 'asc' && order !== 'desc' && <option value={order}>{order}</option>}
                </select><Caret size={15} aria-hidden="true" /></span>
              </label>
              <label htmlFor="ranking-profile">Token profile
                <span className="select-shell"><select id="ranking-profile" value={query.get('profile') ?? ''}
                  onChange={event => change('profile', event.target.value)}>
                  <option value="">Any</option>
                  <option value="1">Only pairs with a profile</option>
                  {query.has('profile') && !['', '1'].includes(query.get('profile') ?? '') &&
                    <option value={query.get('profile') ?? ''}>{query.get('profile')}</option>}
                </select><Caret size={15} aria-hidden="true" /></span>
              </label>
            </div>
            <div className="ranking-ranges">
              {rankingRanges.map(({ name, min, max }) => (
                <fieldset className="ranking-range" key={min}>
                  <legend>{name}</legend>
                  <label>Min <input type="number" min="0" step="any" placeholder="Any" value={query.get(min) ?? ''} onChange={event => change(min, event.target.value)} /></label>
                  <label>Max <input type="number" min="0" step="any" placeholder="Any" value={query.get(max) ?? ''} onChange={event => change(max, event.target.value)} /></label>
                </fieldset>
              ))}
            </div>
            {error && <p className="row-error" role="alert">{error}</p>}
          </div>
          <div className="ranking-actions">
            <button type="button" className="quiet-button" onClick={() => { setListings(exampleListings); setError(''); }}>Reset All to Any</button>
            <div className="action-buttons">
              <button type="button" className="quiet-button" onClick={() => dialog.current?.close()}>Cancel</button>
              <button type="submit" className="primary-button">Apply Filters</button>
            </div>
          </div>
        </form>
      </dialog>
    </>
  );
}


