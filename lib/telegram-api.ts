import type { CollectionRow, Folder } from './collections';

export type TelegramStatus = { configured: boolean; retryAfter: number };
export type PermissionRefresh = TelegramStatus & { completedLinks: string[]; incomplete?: boolean; entries: CollectionRow[] };
export const telegramSetupMessage = 'Telegram API Setup Required. Select Configure Account (Top-Right).';

export class TelegramRequestError extends Error {
  constructor(message: string, readonly status: number, readonly retryAfter = 0) {
    super(message);
  }
}

// pass telegram wait times back to the page with the error
export async function requestTelegram<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, body === undefined ? { signal } : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
  });
  const data = await response.json().catch(() => null) as (T & { error?: string; retryAfter?: number }) | null;
  if (!response.ok || !data) {
    throw new TelegramRequestError(data?.error ?? 'The local app could not reach Telegram.', response.status, data?.retryAfter ?? 0);
  }
  return data as T;
}

export function refreshPermissions(folder: Folder, keys: string[], signal: AbortSignal) {
  return requestTelegram<PermissionRefresh>('/api/telegram/permissions', { folder, keys }, signal);
}


