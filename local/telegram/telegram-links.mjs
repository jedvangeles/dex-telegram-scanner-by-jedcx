import { createHash } from 'node:crypto';
import { Api } from 'teleproto';

export const usernamePattern = /^[a-z0-9_]{1,64}$/i;
const positiveId = /^[1-9]\d{0,18}$/;
const shareCode = /^[a-z0-9_-]{1,160}$/i;
const domainPattern = /^(?:www\.)?(?:t\.me|telegram\.me|telegram\.dog|[a-z0-9_]+\.t\.me)$/i;
function messageId(value) {
  return positiveId.test(value ?? '') && Number(value) <= 2147483647 ? Number(value) : null;
}

// get one format for telegram urls and keep invite codes case sensitive
export function parseTelegramLink(input) {
  let value = input.trim();
  if (!value || value.length > 2048 || /\s/.test(value)) return null;
  if (/^tg:\/\//i.test(value)) {
    const deepLink = URL.parse(value);
    const params = deepLink?.searchParams;
    if (!params || deepLink.username || deepLink.password || deepLink.port) return null;
    const action = deepLink.hostname;
    if (action === 'addlist') value = 'https://t.me/addlist/' + encodeURIComponent(params.get('slug') ?? '');
    else if (action === 'join') value = 'https://t.me/+' + encodeURIComponent(params.get('invite') ?? '');
    else if (action === 'resolve' || action === 'privatepost') {
      const path = action === 'resolve'
        ? encodeURIComponent(params.get('domain') ?? '')
        : 'c/' + encodeURIComponent(params.get('channel') ?? '');
      const post = params.get('post');
      for (const key of ['domain', 'channel', 'post']) params.delete(key);
      value = 'https://t.me/' + path + (post ? '/' + encodeURIComponent(post) : '') +
        (params.size ? '?' + params.toString() : '');
    } else return null;
  }
  const url = URL.parse(/^https?:\/\//i.test(value) ? value : 'https://' + value);
  if (!url || !domainPattern.test(url.hostname) || url.username || url.password || url.port) return null;
  const host = url.hostname.replace(/^www\./, '');
  const paths = url.pathname.replace(/\/+$/, '').split('/').slice(1);
  if (host.endsWith('.t.me') && host !== 't.me') paths.unshift(host.slice(0, -5));
  if (paths[0] === 's' && paths.length > 1) paths.shift();
  const [first, second, ...rest] = paths;
  if (!first) return null;
  const canonical = 'https://t.me/';
  url.searchParams.sort();
  if (first === 'addlist') {
    return shareCode.test(second ?? '') && !rest.length
      ? { kind: 'folder', code: second, url: canonical + 'addlist/' + second } : null;
  }
  const inviteCode = first === 'joinchat' && !rest.length ? second : first.startsWith('+') && !second ? first.slice(1) : null;
  if (inviteCode && shareCode.test(inviteCode)) {
    return { kind: 'invite', code: inviteCode, url: canonical + '+' + inviteCode };
  }
  if (first === 'joinchat' || first.startsWith('+')) return null;
  const privateChat = first === 'c';
  if (privateChat || usernamePattern.test(first) && !['addlist', 'joinchat', 'share', 'addstickers', 'addemoji', 'proxy', 'socks', 'login', 'invoice'].includes(first.toLowerCase())) {
    const ids = privateChat ? rest : paths.slice(1);
    const post = messageId(ids.at(-1));
    const comment = messageId(url.searchParams.get('comment'));
    if ((!privateChat || positiveId.test(second ?? '') && ids.length) &&
        ids.length <= 2 && ids.every(id => messageId(id) !== null)) {
      const pathname = privateChat ? paths.join('/') : [first.toLowerCase(), ...ids].join('/');
      return {
        kind: privateChat ? 'private' : post ? 'post' : 'chat',
        username: privateChat ? null : first.toLowerCase(),
        channel: privateChat ? second : null,
        post, comment,
        url: canonical + pathname + url.search,
      };
    }
  }
  if (privateChat) return null;
  return { kind: 'other', url: canonical + paths.join('/') + url.search };
}

export function peerId(peer) {
  if (peer instanceof Api.PeerChannel) return 'channel:' + peer.channelId;
  if (peer instanceof Api.PeerChat) return 'chat:' + peer.chatId;
  if (peer instanceof Api.PeerUser) return 'user:' + peer.userId;
}

export function audience(count) {
  return Number.isSafeInteger(count) && count > 0 ? count : null;
}

export function hasPostingPermissions(info) {
  return [info?.text, info?.photo, info?.video].some(state => state === 'allowed' || state === 'blocked');
}

// these are group defaults. a bot can still limit a new member
export function groupPermissions(entity, publicLink) {
  const info = {};
  if (entity instanceof Api.Channel && publicLink) {
    if (entity.joinRequest) info.joinMethod = 'approval';
    else if (!entity.min) info.joinMethod = 'open';
  }
  if (entity instanceof Api.Channel) {
    const stars = audience(Number(entity.sendPaidMessagesStars));
    if (stars !== null) info.stars = stars;
    else if (!entity.min) info.stars = 0;
  }
  const rights = entity.defaultBannedRights;
  if (entity.gigagroup || rights?.sendMessages) {
    Object.assign(info, { text: 'blocked', photo: 'blocked', video: 'blocked' });
  } else if (rights) {
    info.text = rights.sendPlain ? 'blocked' : 'allowed';
    info.photo = rights.sendMedia || rights.sendPhotos ? 'blocked' : 'allowed';
    info.video = rights.sendMedia || rights.sendVideos ? 'blocked' : 'allowed';
  }
  return info;
}

export function mentionsVerificationGate(about) {
  const gate = /\b(?:captcha|verif(?:y|ication|ying)\b[^.!?\n]{0,28}\bbot|bot\b[^.!?\n]{0,28}\bverif\w*)\b/i;
  const beforeChat = /\b(?:before|until)\b[^.!?\n]{0,48}\b(?:chat(?:ting)?|speak(?:ing)?|post(?:ing)?|writ(?:e|ing)|send(?:ing)?\s+(?:a\s+)?messages?)\b/i;
  const afterGate = /\b(?:muted|(?:cannot|can[’']t|can\s+only)\s+(?:chat|post|send\s+messages?))\b[^.!?\n]{0,45}\b(?:until|after)\b/i;
  const required = /\b(?:must|required|need to|complete|pass|solve|answer|verify)\b/i;
  const negation = /\b(?:no|without)\s+(?:a\s+)?(?:captcha|verification|bot)|\b(?:optional|not required|no longer required|(?:do not|don't)\s+(?:need|have)\s+to)\b/i;
  return about.split(/[.!?\n]+/).some(part => {
    if (negation.test(part)) return false;
    const before = beforeChat.exec(part);
    const after = afterGate.exec(part);
    const prerequisite = before && part.slice(0, before.index);
    return Boolean(prerequisite && gate.test(prerequisite) && required.test(prerequisite) ||
      after && gate.test(part.slice(after.index + after[0].length)));
  });
}

export function entityMatch(entity, includePrivate = false) {
  const channel = entity instanceof Api.Channel || entity instanceof Api.ChannelForbidden;
  const chat = entity instanceof Api.Chat || entity instanceof Api.ChatForbidden;
  if (!(channel || chat || entity instanceof Api.User) || entity.deleted) return null;
  const username = entity.username || entity.usernames?.find(name => name.active)?.username || '';
  if (!usernamePattern.test(username) && !(includePrivate && (channel || chat))) return null;
  const id = (channel ? 'channel:' : chat ? 'chat:' : 'user:') + entity.id;
  const type = channel
    ? ((entity.megagroup || entity.gigagroup) && !entity.broadcast ? 'group' : 'channel')
    : chat ? 'group' : entity.bot ? 'bot' : 'other';
  const title = channel || chat ? entity.title : [entity.firstName, entity.lastName].filter(Boolean).join(' ');
  const row = { id, title: title || '@' + username, username, type, members: audience(entity.participantsCount) };
  return { entity, row };
}

export function matchesForPeers(response, peers, includePrivate = false) {
  const entities = new Map();
  for (const entity of [...(response.chats ?? []), ...(response.users ?? [])]) {
    const match = entityMatch(entity, includePrivate);
    if (match) entities.set(match.row.id, match);
  }
  const matches = new Map();
  for (const peer of peers) {
    const key = peerId(peer);
    if (entities.has(key)) matches.set(key, entities.get(key));
  }
  return [...matches.values()];
}

function linkRow(target, details = {}) {
  const title = target.username ? '@' + target.username : target.kind === 'folder' ? 'Telegram folder link'
    : target.kind === 'invite' ? 'Telegram invite link' : 'Telegram link';
  return {
    title, username: '', type: 'other', members: null,
    ...details, id: 'link:' + createHash('sha256').update(target.url).digest('hex'), link: target.url,
  };
}

function invitePreview(target, invite) {
  const type = invite.broadcast || invite.channel && !invite.megagroup ? 'channel' : 'group';
  const row = linkRow(target, { title: invite.title || 'Telegram invite link', type, members: audience(invite.participantsCount) });
  return { row };
}

export async function identifyTelegramLink(target, invoke) {
  if (target.kind === 'invite') {
    const invite = await invoke(new Api.messages.CheckChatInvite({ hash: target.code }));
    const source = entityMatch(invite.chat, true);
    return source ?? { ...invitePreview(target, invite), invite };
  }
  if (target.username) {
    const resolved = await invoke(new Api.contacts.ResolveUsername({ username: target.username }));
    const [source] = matchesForPeers(resolved, [resolved.peer]);
    return source;
  }
}


