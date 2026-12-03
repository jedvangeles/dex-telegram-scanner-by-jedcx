const multipliers: Record<string, number> = { K: 1000, M: 1_000_000, B: 1_000_000_000 };

export function audienceCount(label: string) {
  const match = label.trim().match(/^([\d.,\s]+?)\s*([KMB]?)\s+(?:members?|subscribers?)$/i);
  if (!match) return null;
  const multiplier = multipliers[match[2].toUpperCase()] ?? 1;
  const count = Number(match[1].replace(/[,\s]/g, '')) * multiplier;
  return Number.isFinite(count) ? count : null;
}
