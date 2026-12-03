import { savedRankings, savedRankingSource, type Chain, type RankedPair } from './scrape';

// read saved pages in the browser and check for missing ranks
export async function readSavedFiles(files: File[], chain: Chain, limit: number, signal: AbortSignal) {
  const ranked = new Map<number, RankedPair>();
  let source: URL | undefined;
  for (const file of files) {
    signal.throwIfAborted();
    if (file.size > 12 * 1024 * 1024) throw new Error(file.name + ' is larger than 12 MB. Save it as Webpage, HTML Only.');
    try {
      const html = await file.text();
      source ??= savedRankingSource(html, chain);
      const listing = source ?? new URL('https://dexscreener.com/' + chain);
      for (const row of savedRankings(html, listing, chain)) {
        if (row.rank > limit) continue;
        const prior = ranked.get(row.rank);
        if (prior && prior.address !== row.address) throw new Error('Two saved pages disagree on rank ' + row.rank + '. Pick one copy of each results page.');
        ranked.set(row.rank, row);
      }
    } catch (error) {
      throw new Error(file.name + ' — ' + (error as Error).message);
    }
  }
  const list = [...ranked.values()].sort((a, b) => a.rank - b.rank);
  if (list.some((row, index) => row.rank !== index + 1)) {
    throw new Error('The saved rankings have a gap. Include the first results page and each page in order for your import.');
  }
  return list;
}


