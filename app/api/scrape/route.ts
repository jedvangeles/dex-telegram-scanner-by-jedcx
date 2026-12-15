import { chains, classify, lookupRankedPairs, parallel, parseListing, scan, telegramUrl, type Chain, type RankedPair } from '@/lib/scrape';

// each request asks for one listing scan, pair lookup, or preview lookup
export async function POST(request: Request) {
  try {
    const body = await request.text();
    if (body.length > 32000) return Response.json({ error: 'This request is too large.' }, { status: 413 });
    const data = JSON.parse(body);
    if (data?.action === 'scan') {
      const listing = parseListing(data.url, data.chain);
      if (!chains.some(chain => chain.id === data.chain)) return Response.json({ error: 'Select a supported chain.' }, { status: 400 });
      return Response.json(await scan(listing, data.chain as Chain));
    }
    if (data?.action === 'pairs' && chains.some(chain => chain.id === data.chain) && Array.isArray(data.ranked)
        && data.ranked.length <= 100 && data.ranked.every((row: RankedPair | null) => row && Number.isInteger(row.rank)
          && row.rank >= 1 && row.rank <= 500 && typeof row.address === 'string' && /^[a-z0-9]{20,80}$/i.test(row.address))) {
      // stop looking up imported pairs if the user cancels -jedcx
      return Response.json(await lookupRankedPairs(data.ranked, data.chain as Chain, request.signal));
    }
    if (data?.action === 'classify' && Array.isArray(data.urls) && data.urls.length <= 12) {
      const urls = data.urls.map((url: unknown) => telegramUrl(url));
      if (urls.some((url: unknown) => url === null)) return Response.json({ error: 'Use Telegram links for this request.' }, { status: 400 });
      return Response.json({ details: await parallel(urls as string[], 5, classify) });
    }
    return Response.json({ error: 'Unknown scrape request.' }, { status: 400 });
  } catch (error) {
    const message = error instanceof Error && !(error instanceof SyntaxError) ? error.message : 'The scrape request could not be read.';
    const blocked = /^DEX Screener returned HTTP (403|429) for this listing\.$/.test(message);
    return Response.json({ error: message, ...(blocked ? { code: 'listing-blocked' } : {}) }, { status: 422 });
  }
}


