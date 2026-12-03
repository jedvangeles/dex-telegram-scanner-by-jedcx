import type { GroupInfo } from './permissions';
import type { ResultRow } from './result-rows';

export const folderNames = { added: 'Added Folder', saved: 'Saved Folder', trash: 'Trash Bin' } as const;
export type Folder = keyof typeof folderNames;
export type CollectionRow = ResultRow & { folder: Folder; groupInfo?: GroupInfo };
export const folderLabels = { added: 'Added', saved: 'Saved', trash: 'Trash' } as const;

export type CollectionChange =
  | { action: 'move'; folder: Folder; rows: ResultRow[]; source?: Folder; bulk?: boolean }
  | { action: 'add-all'; rows: ResultRow[] }
  | { action: 'import-saved'; rows: ResultRow[] }
  | { action: 'refresh-scanned'; rows: ResultRow[] }
  | { action: 'clear-trash' }
  | { action: 'clear-folder'; folder: Folder; confirm: true };

// read and write the permanent folders through the local server
export async function requestCollections(change?: CollectionChange, signal?: AbortSignal): Promise<{ entries: CollectionRow[]; changed: number }> {
  const response = await fetch('/api/collections', change ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(change), signal,
  } : { signal });
  const data = await response.json().catch(() => null) as { entries: CollectionRow[]; changed: number; error?: string } | null;
  if (!response.ok || !Array.isArray(data?.entries)) throw new Error(data?.error ?? 'Could not open the local collection.');
  return data;
}


