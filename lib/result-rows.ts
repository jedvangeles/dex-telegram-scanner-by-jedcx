import { audienceCount } from './audience-filter';
import { telegramKey, type Result, type TelegramDetails } from './scrape';

export type ResultRow = Result & TelegramDetails;
export type SortColumn = 'rank' | 'telegram' | 'audience' | 'token' | 'marketCap' | 'volume24h';
export type ResultSort = { column: SortColumn; direction: 'ascending' | 'descending' };

const nameOrder = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const byColumn: Record<SortColumn, (row: ResultRow) => string | number | null> = {
  rank: row => row.rank,
  telegram: row => row.name || row.url,
  audience: row => audienceCount(row.audience),
  token: row => row.token || row.symbol || null,
  marketCap: row => row.marketCap,
  volume24h: row => row.volume24h,
};

export function nextSort(column: SortColumn, previous: ResultSort | null): ResultSort | null {
  const first = column === 'rank' || column === 'telegram' || column === 'token' ? 'ascending' : 'descending';
  if (previous?.column !== column) return { column, direction: first };
  if (previous.direction !== first) return null;
  return { column, direction: first === 'ascending' ? 'descending' : 'ascending' };
}

// keep missing values at the bottom in either sort direction
export function sortResultRows<T extends ResultRow>(rows: T[], sort: ResultSort | null) {
  if (!sort) return rows;
  const read = byColumn[sort.column];
  const direction = sort.direction === 'ascending' ? 1 : -1;
  return rows.map(row => ({ row, value: read(row) })).sort((a, b) => {
    if (a.value === null || b.value === null) return Number(a.value === null) - Number(b.value === null);
    const difference = typeof a.value === 'number' && typeof b.value === 'number'
      ? a.value - b.value : nameOrder.compare(String(a.value), String(b.value));
    return direction * difference;
  }).map(item => item.row);
}

export function uniqueLinks<T extends { url: string }>(links: T[]) {
  const unique = new Map<string, T>();
  for (const link of links) {
    const key = telegramRowKey(link);
    if (!unique.has(key)) unique.set(key, link);
  }
  return [...unique.values()];
}

export function telegramRowKey(row: { url: string }) {
  return telegramKey(row.url);
}


