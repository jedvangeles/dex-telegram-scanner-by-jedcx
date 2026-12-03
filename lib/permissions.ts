import { telegramKey } from './scrape';

export const mediaPermissions = [['text', 'Text'], ['photo', 'Photo'], ['video', 'Video']] as const;
const permissionStates = ['allowed', 'blocked'] as const;

type Media = typeof mediaPermissions[number][0];
export type GroupInfo = Partial<Record<Media, 'allowed' | 'blocked'>> & {
  joinMethod?: 'open' | 'approval';
  verificationBot?: boolean;
  stars?: number;
};

const direct = { key: 'direct-join', label: 'direct join', description: 'Telegram allows joining without admin approval. Post-join verification can still apply.' };
const joinRequest = { key: 'approval', label: 'join request', description: 'Telegram requires an administrator to approve join requests.' };
export const permissionOptions = [
  ...mediaPermissions.map(([key]) => ({
    label: key, choices: permissionStates.map(state => ({ key: key + '-' + state, label: state })),
  })),
  { label: 'joining', choices: [direct, joinRequest] },
  { label: 'payment', choices: [{ key: 'stars', label: 'stars required' }] },
];

export function hasPostingPermissions(info?: GroupInfo) {
  return mediaPermissions.some(([key]) => info?.[key] === 'allowed' || info?.[key] === 'blocked');
}

// show a posting badge only when its group default is known
export function postingBadges(info: GroupInfo = {}) {
  const badges: { key: string; label: string; state: string; description: string }[] = [];
  if (info.stars && info.stars > 0) {
    badges.push({ key: 'stars', label: 'stars', state: 'stars', description: 'Telegram reports a fee of ' + info.stars + ' Stars per message. Some members may be exempt.' });
  }
  for (const [key, label] of mediaPermissions) {
    const state = info[key];
    if (state !== 'allowed' && state !== 'blocked') continue;
    badges.push({ key: key + '-' + state, label: key, state,
      description: label + ' under the group’s default permissions · ' + state + '. New-member restrictions can still apply.' });
  }
  if (info.joinMethod === 'open') badges.push({ ...direct, state: 'unknown' });
  if (info.joinMethod === 'approval') badges.push({ ...joinRequest, state: 'unknown' });
  return badges;
}

// posts from the same group share a permission check
export function permissionLinkKey(url: string) {
  const key = telegramKey(url);
  const path = key.split('?')[0];
  const parts = path.split('/');
  if (parts.length === 2 && /^\+[a-z0-9_-]+$/i.test(parts[1])) return path;
  if (parts[1] === 'c' && /^\d+$/.test(parts[2] ?? '')) return '/c/' + parts[2];
  if (/^[a-z0-9_]+$/i.test(parts[1] ?? '') && (parts.length === 2 || /^\d+$/.test(parts[2] ?? ''))) return '/' + parts[1];
  return key;
}


