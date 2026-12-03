import { chains, parseListing, type Chain } from './scrape';

// start with the plain chain urls until filters are applied -jedcx
export const exampleListings: Record<Chain, string> = {
  solana: 'https://dexscreener.com/solana',
  bsc: 'https://dexscreener.com/bsc',
  ethereum: 'https://dexscreener.com/ethereum',
};

export const rankingRanges = [
  { name: 'Liquidity (USD)', min: 'minLiq', max: 'maxLiq' },
  { name: 'Market cap (USD)', min: 'minMarketCap', max: 'maxMarketCap' },
  { name: 'Pair age (hours)', min: 'minAge', max: 'maxAge' },
  { name: '24h volume (USD)', min: 'min24HVol', max: 'max24HVol' },
  { name: 'Fully diluted valuation (USD)', min: 'minFdv', max: 'maxFdv' },
  { name: '24h transactions', min: 'min24HTxns', max: 'max24HTxns' },
] as const;

export type Listings = Record<Chain, string>;

export function initialRankingListings(listings: Listings): Listings {
  const initial = { ...exampleListings };
  for (const { id } of chains) {
    try {
      initial[id] = parseListing(listings[id], id, true).href;
    } catch {
      // start the editor with a valid example if the input is blank or invalid.
    }
  }
  return initial;
}

// change one filter without resetting the rest of the listing url
export function updateRankingListing(listing: string, chain: Chain, key: string, value: string) {
  const url = parseListing(listing, chain, true);
  if (value) url.searchParams.set(key, value);
  else url.searchParams.delete(key);
  return url.href;
}

export function rankingValidation(listing: string, chain: Chain) {
  const { searchParams } = parseListing(listing, chain, true);
  for (const range of rankingRanges) {
    const low = searchParams.get(range.min);
    const high = searchParams.get(range.max);
    if ([low, high].some(value => value && (!Number.isFinite(Number(value)) || Number(value) < 0))) {
      return range.name + ' needs a nonnegative number.';
    }
    if (low && high && Number(low) > Number(high)) return range.name + ' minimum exceeds its maximum.';
  }
  return '';
}


