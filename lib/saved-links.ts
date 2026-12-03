import type { ResultRow } from './result-rows';

const databaseName = 'dex-tg-scanner';
const storeName = 'saved-results';

export async function readSavedRows(): Promise<ResultRow[]> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  try {
    return await new Promise<ResultRow[]>((resolve, reject) => {
      const transaction = database.transaction(storeName, 'readonly');
      transaction.onabort = () => reject(transaction.error);
      const store = transaction.objectStore(storeName);
      const request = store.getAll();
      transaction.oncomplete = () => resolve(request.result);
    });
  } finally {
    database.close();
  }
}

