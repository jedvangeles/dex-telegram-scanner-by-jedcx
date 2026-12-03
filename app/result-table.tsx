import type { ReactNode } from 'react';
import { Duplicate, Sort, SortDown, SortUp, Success } from './scanner-icons';
import { chains, types } from '@/lib/scrape';
import { telegramRowKey, type ResultRow, type ResultSort, type SortColumn } from '@/lib/result-rows';
import { postingBadges, type GroupInfo } from '@/lib/permissions';
import { folderLabels, type Folder } from '@/lib/collections';

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

function dollars(value: number | null) {
  return typeof value === 'number' ? usd.format(value) : '—';
}

const columns: { label: string; sortBy?: SortColumn }[] = [
  { label: 'Rank#', sortBy: 'rank' },
  { label: 'Chain' },
  { label: 'Telegram Name', sortBy: 'telegram' },
  { label: 'Type & Audience', sortBy: 'audience' },
  { label: 'Token Name', sortBy: 'token' },
  { label: 'Market Cap', sortBy: 'marketCap' },
  { label: '24H Volume', sortBy: 'volume24h' },
  { label: 'Contract Address' },
];

// the active folder decides which badges and buttons appear
export function ResultTable({ rows, sort, onSort, copied, onCopy, actions, folders, temporary, showTemporary, showPermissions }: {
  rows: (ResultRow & { groupInfo?: GroupInfo })[];
  sort?: ResultSort | null;
  onSort?: (column: SortColumn) => void;
  copied: string;
  onCopy: (text: string, key: string) => void;
  actions?: (row: ResultRow) => ReactNode;
  folders: ReadonlyMap<string, Folder>;
  temporary: ReadonlyMap<string, ResultRow>;
  showTemporary: boolean;
  showPermissions: boolean;
}) {
  return (
    <div className="table-container">
      <table>
        <thead><tr>
          {columns.map(({ label, sortBy }) => {
            const direction = sort && sort.column === sortBy ? sort.direction : undefined;
            const Icon = direction === 'ascending' ? SortUp : direction === 'descending' ? SortDown : Sort;
            const buttonName = sortBy === 'audience' ? 'Sort by member or subscriber count' : 'Sort by ' + label.toLowerCase();
            return (
              <th key={label} scope="col" aria-sort={direction} className={sortBy === 'rank' || label === 'Chain' ? 'compact-column' : undefined}>
                {sortBy && onSort
                  ? <button type="button" className="sort-button" aria-label={buttonName} title={buttonName} onClick={() => onSort(sortBy)}>
                    {label} <Icon size={14} aria-hidden="true" />
                  </button>
                  : label}
              </th>
            );
          })}
          {actions && <th scope="col">Actions</th>}
        </tr></thead>
        <tbody>
          {rows.map(row => {
            const key = telegramRowKey(row);
            const folder = folders.get(key);
            return <tr key={key}>
              <td className="rank compact-column">{row.rank}</td>
              <td className="compact-column">{chains.find(chain => chain.id === row.chain)?.ticker}</td>
              <td className="telegram-cell">
                <div className="telegram-name">
                  <strong>{row.name || row.url}</strong>
                  <button type="button" className="quiet-button copy-entry" onClick={() => onCopy(row.url, 'telegram:' + key)}
                    title="Copy Telegram link" aria-label={'Copy Telegram link for ' + (row.name || row.url)}>
                    {copied === 'telegram:' + key ? <Success size={15} /> : <Duplicate size={15} />}
                  </button>
                </div>
                <div className="telegram-link">
                  <a href={row.url} target="_blank" rel="noreferrer">{row.url}</a>
                  {folder && <span className={'folder-label ' + folder}>{folderLabels[folder]}</span>}
                  {showTemporary && temporary.has(key) && <span className="folder-label temp">temp</span>}
                  {showPermissions && row.type === 'group' && postingBadges(row.groupInfo).map(badge =>
                    <span key={badge.key} className={'folder-label permission-' + badge.state}
                      title={badge.description} role="img" aria-label={badge.description}>{badge.label}</span>)}
                </div>
              </td>
              <td>
                <span className={'type-label ' + row.type}>{
                  row.visibility === 'public' ? 'Public Group'
                    : row.visibility === 'private' ? 'Private group'
                    : types.find(type => type.id === row.type)?.singular
                }</span>
                {row.audience && <span className="audience">{row.audience}</span>}
                {row.visibility === 'unknown' && <span className="audience">Visibility unknown</span>}
              </td>
              <td className="token"><strong>{row.token || '—'}</strong>{row.symbol && <small>{row.symbol}</small>}</td>
              <td className="amount">{dollars(row.marketCap)}</td>
              <td className="amount">{dollars(row.volume24h)}</td>
              <td>{row.contract ? <div className="contract">
                <code>{row.contract}</code>
                <button type="button" onClick={() => onCopy(row.contract, 'contract:' + key)} title="Copy contract address" aria-label={'Copy contract address for ' + (row.symbol || row.token)}>
                  {copied === 'contract:' + key ? <Success size={15} aria-hidden="true" /> : <Duplicate size={15} aria-hidden="true" />}
                </button>
              </div> : '—'}</td>
              {actions && <td className="row-actions-cell">{actions(row)}</td>}
            </tr>;
          })}
        </tbody>
      </table>
    </div>
  );
}


