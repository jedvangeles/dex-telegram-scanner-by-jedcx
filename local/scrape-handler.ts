import { POST as standardPost } from '../app/api/scrape/route';
import { lookupRankedPairs, parseListing, parseRanking, type Chain } from '../lib/scrape';

type ParseSnapshot = (html: string) => ReturnType<typeof parseRanking>;
type Capture = (url: URL, read: ParseSnapshot, signal: AbortSignal) => Promise<ReturnType<ParseSnapshot>>;

export async function POST(request: Request, capture: Capture, isBlocked: (error: unknown) => boolean) {
  const body = await request.clone().json().catch(() => null) as { action?: string; url?: string; chain?: Chain } | null;
  // only a url scan needs the browser. keep pair and preview lookups on the usual route -jedcx
  if (body?.action !== 'scan') return standardPost(request);

  try {
    const listing = parseListing(body.url, body.chain);
    const chain = body.chain as Chain;
    const { ranked, next } = await capture(listing, html => parseRanking(html, listing, chain), request.signal);
    const results = await lookupRankedPairs(ranked, chain, request.signal);
    return Response.json({ ...results, next });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The listing could not be captured.';
    return Response.json({ error: message, ...(isBlocked(error) ? { code: 'listing-blocked' } : {}) }, { status: 422 });
  }
}
