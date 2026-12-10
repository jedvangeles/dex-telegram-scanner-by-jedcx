export const chains = [
  { id: 'solana', name: 'Solana', ticker: 'SOL' },
  { id: 'bsc', name: 'BNB Smart Chain', ticker: 'BSC' },
  { id: 'ethereum', name: 'Ethereum', ticker: 'ETH' },
] as const;

export const types = [
  { id: 'group', name: 'Groups', singular: 'Group' },
  { id: 'channel', name: 'Channels', singular: 'Channel' },
  { id: 'bot', name: 'Bots', singular: 'Bot' },
  { id: 'other', name: 'Other', singular: 'Other' },
] as const;

export type Chain = (typeof chains)[number]['id'];
export type LinkType = (typeof types)[number]['id'];
export type TelegramDetails = {
  type: LinkType;
  name: string;
  audience: string;
  visibility: 'public' | 'private' | 'unknown' | null;
};

export type Result = {
  chain: Chain;
  rank: number;
  pair: string;
  token: string;
  symbol: string;
  contract: string;
  marketCap: number | null;
  volume24h: number | null;
  url: string;
};

export type PageResult = {
  pairs: number;
  checked: number;
  missing: number;
  next: string | null;
  links: Result[];
};
export type RankedPair = { rank: number; address: string };

const dexOrigin = 'https://dexscreener.com';
const dexApi = 'https://api.dexscreener.com';
const telegramHosts = ['t.me', 'telegram.me', 'telegram.dog'];
const listingRoutes = new RegExp('^/(' + chains.map(chain => chain.id).join('|') + ')(/[a-z0-9][a-z0-9-]{0,28})?$');
const rankingPage = /\/page-([1-9][0-9]?)$/;
const telegramName = /^[a-z0-9_]{1,64}$/i;
const telegramReserved = new Set([
  'addemoji', 'addlist', 'addstickers', 'addstyle', 'addtheme', 'auction',
  'auth', 'boost', 'call', 'confirmphone', 'contact', 'giftcode', 'invoice',
  'login', 'nft', 'proxy', 'setlanguage', 'share', 'socks', 'web', 'c', 'm',
]);

// only accept ranking urls for the selected chain
export function parseListing(input: unknown, chain: unknown, restart = false) {
  if (typeof input !== 'string' || input.length > 2048 || !chains.some(row => row.id === chain)) {
    throw new Error('Enter a valid DEX Screener listing URL.');
  }
  const url = URL.parse(input.trim().replaceAll('\\&', '&'));
  if (!url || url.protocol !== 'https:' || !['dexscreener.com', 'www.dexscreener.com'].includes(url.hostname)
      || url.port || url.username || url.password) {
    throw new Error('Use an HTTPS link from dexscreener.com.');
  }

  const path = url.pathname.replace(/\/$/, '');
  const base = path.replace(rankingPage, '');
  if (base.match(listingRoutes)?.[1] !== chain) {
    throw new Error('Use a filtered listing for this chain. Open the rankings page and copy its URL.');
  }
  url.hostname = 'dexscreener.com';
  url.pathname = restart ? base : path;
  url.hash = '';
  return url;
}

function plainText(html: string) {
  return html.replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;|&#xA0;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ').trim();
}

function sameFilters(a: URL, b: URL) {
  const first = new URLSearchParams(a.search);
  const second = new URLSearchParams(b.search);
  first.sort();
  second.sort();
  return first.toString() === second.toString();
}

// read ranks from the page and keep the same filters on the next page
export function parseRanking(html: string, listing: URL, chain: Chain, saved = false) {
  const rows = new Map<number, string>();
  // solana links can be lowercase even when the page data has the real address -jedcx
  const solanaAddresses = new Map<string, string | null>();
  if (chain === 'solana') {
    for (const [, address] of html.matchAll(/"pairAddress"\s*:\s*"([1-9A-HJ-NP-Za-km-z]{32,44})"/g)) {
      const key = address.toLowerCase();
      if (!solanaAddresses.has(key)) solanaAddresses.set(key, address);
      else if (solanaAddresses.get(key) !== address) solanaAddresses.set(key, null);
    }
  }
  const page = Number(listing.pathname.match(rankingPage)?.[1] ?? '1');
  const base = listing.pathname.replace(rankingPage, '');
  const nextPath = base + '/page-' + (page + 1);
  let next: string | null = null;

  for (const match of html.matchAll(/<a\b[^>]*?\shref\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a\s*>/gi)) {
    const href = URL.parse(match[2].replace(/&amp;/gi, '&'), listing);
    if (!href || ![dexOrigin, 'https://www.dexscreener.com'].includes(href.origin) || href.username || href.password) continue;
    const pathname = href.pathname.replace(/\/$/, '');
    if (pathname === nextPath && sameFilters(href, listing)) next = parseListing(href.href, chain).href;
    const parts = pathname.split('/');
    if (parts.length !== 3 || parts[1] !== chain || !/^[a-z0-9]{20,80}$/i.test(parts[2])) continue;
    const firstSpan = match[3].match(/<span\b[^>]*>([\s\S]*?)<\/span\s*>/i)?.[1];
    if (!firstSpan) continue;
    const rank = Number(plainText(firstSpan).match(/^#\s*([\d,]+)$/)?.[1]?.replaceAll(',', ''));
    if (Number.isInteger(rank) && rank > 0) {
      const address = parts[2];
      rows.set(rank, address === address.toLowerCase() ? solanaAddresses.get(address) ?? address : address);
    }
  }

  if (!rows.size && !/Nothing to see here(?:\.{3}|…)|No (?:pairs|results) found/i.test(html)) {
    throw new Error('The listing returned without ranked pairs or a confirmed empty-result message.');
  }

  const ranked = Array.from(rows, ([rank, address]) => ({ rank, address })).sort((a, b) => a.rank - b.rank);
  const range = html.match(/Showing(?:(?:<!--[^>]*-->)|\s)*pairs([^<]*(?:<!--[^>]*-->[^<]*){0,10})/i);
  const numbers = range && plainText('Showing pairs' + range[1]).match(/pairs\s+[\d,]+\s*[-–]\s*([\d,]+)\s+of\s+([\d,]+)/i);
  const hasMore = numbers && Number(numbers[1].replaceAll(',', '')) < Number(numbers[2].replaceAll(',', ''));
  if (!saved && !next && hasMore) throw new Error('DEX Screener reported more results, but its next-page link was unavailable.');
  return { ranked, next };
}

export function savedRankingSource(html: string, chain: Chain) {
  const original = html.slice(0, 4096).match(/<!--\s*saved from url=\(\d+\)(https?:\S+)\s*-->/i)?.[1];
  return original ? parseListing(original.replace(/&amp;/gi, '&'), chain, true) : undefined;
}

export function savedRankings(html: string, listing: URL, chain: Chain) {
  const saved = savedRankingSource(html, chain);
  if (saved && (saved.pathname !== listing.pathname || !sameFilters(saved, listing))) {
    throw new Error('The saved page uses a different listing URL or filters.');
  }
  return parseRanking(html, listing, chain, true).ranked;
}

export function telegramUrl(candidate: unknown): string | null {
  if (typeof candidate !== 'string' || candidate.length > 2048) return null;
  const value = candidate.trim();
  const input = /^(?:www\.)?(?:t\.me|telegram\.me|telegram\.dog)\//i.test(value) ? 'https://' + value : value;
  const url = URL.parse(input);
  if (!url || url.username || url.password || url.port) return null;
  if (url.protocol === 'tg:') {
    const action = url.hostname || url.pathname;
    const params = new URLSearchParams(url.search);
    if (action === 'resolve') {
      const name = params.get('domain') ?? '';
      if (!telegramName.test(name)) return null;
      const post = params.get('post') ?? '';
      params.delete('domain');
      if (/^[0-9]+$/.test(post)) params.delete('post');
      const query = params.size ? '?' + params.toString() : '';
      return 'https://t.me/' + name + (/^[0-9]+$/.test(post) ? '/' + post : '') + query;
    }
    if (action === 'join' && /^[a-z0-9_-]+$/i.test(params.get('invite') ?? '')) {
      return 'https://t.me/+' + params.get('invite');
    }
    // telegram-specific actions such as proxy or sticker links can retain their native url.
    if (/^[a-z][a-z0-9]*$/i.test(action)) {
      return 'tg://' + action + url.search;
    }
    return null;
  }
  if (!['https:', 'http:'].includes(url.protocol)) return null;
  let path = url.pathname.replace(/\/+$/, '');
  const host = url.hostname.replace(/^www\./, '');
  if (host.endsWith('.t.me') && telegramName.test(host.slice(0, -5))) {
    path = '/' + host.slice(0, -5) + path;
  } else if (!telegramHosts.includes(host)) {
    return null;
  }
  if (!path.startsWith('/') || path === '/') return null;
  path = path.replace(/^\/joinchat\/([a-z0-9_-]+)$/i, '/+$1');
  return 'https://t.me' + path + url.search;
}

// normalize a telegram link before checking for duplicates -jedcx
export function telegramKey(url: string) {
  const parsed = new URL(telegramUrl(url) ?? url);
  const params = new URLSearchParams(parsed.search);
  params.sort();
  const query = params.size ? '?' + params.toString() : '';
  if (parsed.protocol === 'tg:') return 'tg://' + (parsed.hostname || parsed.pathname) + query;
  const parts = parsed.pathname.split('/');
  if (parts[1] === 's' && telegramName.test(parts[2] ?? '')) parts.splice(1, 1);
  if (telegramName.test(parts[1] ?? '')) parts[1] = parts[1].toLowerCase();
  return parts.join('/') + query;
}

type Entry = { type?: string; platform?: string; url?: string; handle?: string };
type Pair = {
  chainId: string;
  pairAddress: string;
  baseToken?: { address?: string; name?: string; symbol?: string };
  marketCap?: number | null;
  volume?: { h24?: number | null };
  info?: { socials?: Entry[]; websites?: Entry[] };
};

function linkCandidates(info: Pair['info']) {
  const links = new Set<string>();
  for (const item of [...(info?.socials ?? []), ...(info?.websites ?? [])]) {
    if (!item) continue;
    const platform = (item.type ?? item.platform ?? '').toLowerCase();
    const handle = (item.handle ?? '').trim().replace(/^@/, '');
    const canonical = telegramUrl(item.url)
      ?? (platform === 'telegram' ? telegramUrl(handle) ?? (telegramName.test(handle) ? 'https://t.me/' + handle : null) : null);
    if (canonical) links.add(canonical);
  }
  return Array.from(links);
}

export async function parallel<T, R>(values: readonly T[], limit: number, operation: (value: T) => Promise<R>) {
  const result: R[] = new Array(values.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(values.length, limit) }, async () => {
    while (next < values.length) {
      const index = next++;
      result[index] = await operation(values[index]);
    }
  }));
  return result;
}

async function fetchPublic(url: URL, timeout: number, accept: string) {
  return fetch(url, { headers: { accept }, redirect: 'manual', signal: AbortSignal.timeout(timeout) });
}

let nextPairRequest = 0;
let pairRateLimitedUntil = 0;

// space out api calls across chains, including single pair lookups -jedcx
async function getPairs(chain: Chain, addresses: string[], signal?: AbortSignal): Promise<Pair[]> {
  signal?.throwIfAborted();
  const start = Math.max(Date.now(), nextPairRequest);
  nextPairRequest = start + 250;
  try {
    const wait = start - Date.now();
    if (wait > 0) await new Promise<void>(resolve => setTimeout(resolve, wait));
    signal?.throwIfAborted();
    if (Date.now() < pairRateLimitedUntil) throw new Error('DEX Screener rate limited pair lookups (HTTP 429). Try again shortly.');
    const url = new URL('/latest/dex/pairs/' + chain + '/' + addresses.join(','), dexApi);
    const timeout = AbortSignal.timeout(14000);
    const response = await fetch(url, {
      headers: { accept: 'application/json' },
      redirect: 'error',
      credentials: 'omit',
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    });
    if (response.status === 429) {
      const retry = response.headers.get('retry-after');
      const seconds = retry === null ? NaN : Number(retry);
      const retryAt = retry === null ? NaN : Date.parse(retry);
      pairRateLimitedUntil = Math.max(pairRateLimitedUntil, Date.now() + (
        Number.isFinite(seconds) ? Math.max(1000, seconds * 1000)
          : Number.isFinite(retryAt) ? Math.max(1000, retryAt - Date.now()) : 60000
      ));
      throw new Error('DEX Screener rate limited pair lookups (HTTP 429). Try again shortly.');
    }
    if (response.status === 404 || (addresses.length > 1 && [400, 414, 422].includes(response.status))) return [];
    if (!response.ok) throw new Error('DEX Screener pair lookup returned HTTP ' + response.status + '.');
    const payload = await response.json() as { pairs?: Pair[] | null; pair?: Pair | null } | null;
    if (payload?.pairs?.length && Array.isArray(payload.pairs)) return payload.pairs;
    if (payload?.pair) return [payload.pair];
    if (payload?.pairs === null || Array.isArray(payload?.pairs) || payload?.pair === null) return [];
    throw new Error('DEX Screener returned an unexpected pair lookup response.');
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof Error && error.message.startsWith('DEX Screener')) throw error;
    throw new Error('Could not read pair details from the DEX Screener API. Check your connection and try again.');
  }
}

function moneyValue(value: number | null | undefined) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export async function scan(listing: URL, chain: Chain): Promise<PageResult> {
  let response: Response;
  try {
    response = await fetchPublic(listing, 18000, 'text/html');
  } catch (error) {
    console.warn('DEX Screener listing request failed', error);
    throw new Error('DEX Screener did not respond. Try this listing again.');
  }
  if (!response.ok) {
    throw new Error('DEX Screener returned HTTP ' + response.status + ' for this listing.');
  }
  const { ranked, next } = parseRanking(await response.text(), listing, chain);
  return { ...(await lookupRankedPairs(ranked, chain)), next };
}

// get the token details for the ranked pairs we already found
export async function lookupRankedPairs(ranked: readonly RankedPair[], chain: Chain, signal?: AbortSignal): Promise<PageResult> {
  // keep solana addresses case sensitive when sending and matching them -jedcx
  const key = (address: string) => chain === 'solana' ? address : address.toLowerCase();
  const addresses = [...new Set(ranked.map(row => key(row.address)))];
  const chunks = Array.from({ length: Math.ceil(addresses.length / 20) }, (_, index) => addresses.slice(index * 20, (index + 1) * 20));
  const pairs = new Map<string, Pair>();
  let failure: unknown;
  const collect = async (requested: string[]) => {
    try {
      for (const pair of await getPairs(chain, requested, signal)) {
        if (pair?.chainId !== chain || typeof pair.pairAddress !== 'string') continue;
        const address = key(pair.pairAddress);
        if (requested.includes(address)) pairs.set(address, pair);
      }
    } catch (error) {
      signal?.throwIfAborted();
      failure ??= error;
      return false;
    }
    return true;
  };
  // try individual addresses if the api accepted a batch but left pairs out -jedcx
  const retry = (await parallel(chunks, 4, async chunk =>
    await collect(chunk) && chunk.length > 1 ? chunk.filter(address => !pairs.has(address)) : []
  )).flat();
  if (!failure) await parallel(retry, 4, address => failure ? Promise.resolve(false) : collect([address]));
  if (ranked.length && !pairs.size) {
    if (failure) throw failure;
    throw new Error('The rankings loaded, but DEX Screener returned no matching pair details.');
  }
  const links: Result[] = [];
  let checked = 0;
  for (const { address, rank } of ranked) {
    const pair = pairs.get(key(address));
    if (!pair) continue;
    checked++;
    for (const url of linkCandidates(pair.info)) {
      links.push({
        chain, rank, pair: address, url,
        token: pair.baseToken?.name ?? '',
        symbol: pair.baseToken?.symbol ?? '',
        contract: pair.baseToken?.address ?? '',
        marketCap: moneyValue(pair.marketCap),
        volume24h: moneyValue(pair.volume?.h24),
      });
    }
  }
  return { pairs: ranked.length, checked, missing: ranked.length - checked, next: null, links };
}

function pageField(html: string, name: string) {
  const classField = new RegExp('<([a-z0-9]+)\\b[^>]*\\sclass=["\'][^"\']*\\b' + name + '\\b[^"\']*["\'][^>]*>([\\s\\S]*?)<\\/\\1\\s*>', 'gi');
  return Array.from(html.matchAll(classField), match => plainText(match[2])).join(' ');
}

export function classifyPreview(html: string): LinkType | null {
  const extra = pageField(html, 'tgme_page_extra') + ' ' + pageField(html, 'tgme_channel_info_counters');
  const action = pageField(html, 'tgme_action_button_new') + ' ' + pageField(html, 'tgme_page_context_link');
  const heading = plainText(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '');
  const namedHeading = pageField(html, 'tgme_page_title') ? heading : '';
  if (/\bsubscribers?\b/i.test(extra) || /\b(?:join|preview) channel\b/i.test(action + ' ' + namedHeading)) return 'channel';
  if (/\bmembers?\b/i.test(extra) || /\bjoin group\b/i.test(action + ' ' + namedHeading)) return 'group';
  if (/\b(?:start|add|open) bot\b/i.test(action) || /\bTelegram:\s*Launch @/i.test(heading)) return 'bot';
  if (/\badd sticker/i.test(action) || (/\bsend message\b/i.test(action) && pageField(html, 'tgme_page_title'))) return 'other';
  return null;
}

function telegramTitle(html: string) {
  const text = pageField(html, 'tgme_page_title');
  return text.replace(/&(?:#([0-9]{1,7})|#x([0-9a-f]{1,6})|([a-z]+));/gi, (matched, decimal, hex, named) => {
    const characters: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
    if (named) return characters[named.toLowerCase()] ?? matched;
    const code = Number.parseInt(decimal ?? hex, decimal ? 10 : 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : matched;
  });
}

function previewAudience(html: string) {
  const details = pageField(html, 'tgme_page_extra') + ' ' + pageField(html, 'tgme_channel_info_counters');
  const match = details.match(/([\d][\d., ]*(?:\s*[KMB])?)\s+(members?|subscribers?)\b/i);
  if (!match) return '';
  const value = match[1].trim();
  const count = /^\d[\d, ]*$/.test(value)
    ? new Intl.NumberFormat('en-US').format(Number(value.replace(/[ ,]/g, '')))
    : value;
  return count + ' ' + match[2].toLowerCase();
}

// read the public preview for the link type and audience
export async function classify(url: string): Promise<TelegramDetails> {
  const parsed = new URL(url);
  const other: TelegramDetails = { type: 'other', name: '', audience: '', visibility: null };
  if (parsed.protocol === 'tg:') return other;
  const parts = parsed.pathname.split('/').filter(Boolean);
  if (parts[0] === 's' && parts.length > 1) parts.shift();
  if (telegramReserved.has(parts[0]?.toLowerCase())) return other;
  const name = parts[0] ?? '';
  if (!telegramName.test(name) && !/^\+[a-z0-9_-]+$/i.test(name)) return other;
  let previewName = '';
  for (const host of ['telegram.me', 'telegram.dog']) {
    try {
      const preview = await fetchPublic(new URL('/' + name, 'https://' + host), 9500, 'text/html');
      if (!preview.ok) continue;
      const body = await preview.text();
      const type = classifyPreview(body);
      const title = telegramTitle(body);
      if (type) {
        let visibility: TelegramDetails['visibility'] = null;
        if (type === 'group') {
          const description = pageField(body, 'tgme_page_extra');
          visibility = /\bprivate group\b/i.test(description) ? 'private'
            : telegramName.test(name) || /\bpublic group\b/i.test(description) ? 'public' : 'unknown';
        }
        return { type, name: title || previewName, audience: previewAudience(body), visibility };
      }
      previewName ||= title;
    } catch {
      // a destination can have an incomplete public preview on one telegram alias.
    }
  }
  return { ...other, name: previewName };
}


