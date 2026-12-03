import { readFileSync } from 'node:fs';
import { Api, TelegramClient } from 'teleproto';
import { StringSession } from 'teleproto/sessions';
import { FloodWaitError, UnauthorizedError } from 'teleproto/errors';
import { entityMatch, groupPermissions, hasPostingPermissions, identifyTelegramLink, mentionsVerificationGate, parseTelegramLink } from './telegram-links.mjs';

const callOptions = { timeout: 10000, maxRetryCount: 0 };

function chatDetailsRequest(entity) {
  if (entity instanceof Api.Channel && entity.accessHash != null && !entity.min) {
    const channel = new Api.InputChannel({ channelId: entity.id, accessHash: entity.accessHash });
    return new Api.channels.GetFullChannel({ channel });
  }
  if (entity instanceof Api.Chat && !entity.deactivated && !entity.migratedTo) {
    return new Api.messages.GetFullChat({ chatId: entity.id });
  }
}

function applyGroupDetails(info, entity, publicLink, about) {
  if (entity) Object.assign(info, groupPermissions(entity, publicLink));
  if (typeof about === 'string') info.verificationBot = mentionsVerificationGate(about);
}

async function readStoredGroup(row, info, invoke, findPrivatePeer) {
  const target = row.link ? parseTelegramLink(row.link)
    : row.username ? parseTelegramLink('https://t.me/' + row.username) : null;
  let expectedId = row.id.startsWith('link:') ? null : row.id;
  let request;
  if (target?.username || target?.kind === 'invite') {
    const identity = await identifyTelegramLink(target, invoke);
    if (identity?.row.type !== 'group') return;
    if (identity.entity && expectedId && expectedId !== identity.row.id) return;
    if (!identity.entity) {
      if (identity.invite instanceof Api.ChatInvite) {
        info.joinMethod = identity.invite.requestNeeded ? 'approval' : 'open';
        applyGroupDetails(info, null, false, identity.invite.about);
      }
      return;
    }
    Object.assign(info, groupPermissions(identity.entity, Boolean(target.username)));
    expectedId = identity.row.id;
    request = chatDetailsRequest(identity.entity);
  } else if (expectedId?.startsWith('chat:')) {
    request = new Api.messages.GetFullChat({ chatId: BigInt(expectedId.slice(5)) });
  } else {
    if (target?.kind === 'private') {
      const linkId = 'channel:' + target.channel;
      if (expectedId && expectedId !== linkId) return;
      expectedId = linkId;
    }
    if (!expectedId?.startsWith('channel:')) return;
    const peer = await findPrivatePeer(BigInt(expectedId.slice(8)));
    if (!peer) return;
    const channel = new Api.InputChannel({ channelId: peer.channelId, accessHash: peer.accessHash });
    request = new Api.channels.GetFullChannel({ channel });
  }
  if (!request) return;
  const result = await invoke(request);
  const group = result.chats?.map(chat => entityMatch(chat, true))
    .find(match => match?.row.id === expectedId && match.row.type === 'group');
  if (group) applyGroupDetails(info, group.entity, Boolean(target?.username), result.fullChat?.about);
}

export class TelegramProblem extends Error {
  constructor(message, status, retryAfter = 0) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export function makeClient({ apiId, apiHash, session = '' }) {
  const client = new TelegramClient(new StringSession(session), apiId, apiHash, {
    connectionRetries: 2,
    retryDelay: 700,
    timeout: 8,
    floodSleepThreshold: 0,
    autoReconnect: false,
  });
  client.setLogLevel('none');
  return client;
}

// reuse the login session for permission checks
export function createTelegramPermissions(path) {
  let client;
  let currentSession = '';
  let retryAt = 0;
  let expired = false;

  function config() {
    try {
      const data = JSON.parse(readFileSync(path, 'utf8'));
      if (Number.isInteger(data.apiId) && data.apiId > 0 && /^[a-f0-9]{32}$/i.test(data.apiHash) && typeof data.session === 'string' && data.session) {
        return data;
      }
    } catch {
      // the setup tool writes the credentials only after a successful sign-in.
    }
  }

  async function close() {
    const active = client;
    client = undefined;
    await active?.destroy();
  }

  // hold the next call until the telegram wait time ends
  function pauseLookups(seconds) {
    retryAt = Date.now() + seconds * 1000;
  }

  async function withTelegram(signal, run) {
    const credentials = config();
    if (!credentials) throw new TelegramProblem('Telegram API Setup Required. Select Configure Account (Top-Right).', 401);

    if (credentials.session !== currentSession) {
      await close();
      currentSession = credentials.session;
      retryAt = 0;
      expired = false;
    }
    if (expired) throw new TelegramProblem('Telegram ended this session. Select Configure Account (Top-Right).', 401);
    const secondsLeft = Math.ceil((retryAt - Date.now()) / 1000);
    if (secondsLeft > 0) throw new TelegramProblem('Telegram has temporarily limited lookups. Try again in ' + secondsLeft + ' seconds.', 429, secondsLeft);

    const options = { ...callOptions, abortSignal: signal };
    try {
      if (!client) client = makeClient(credentials);
      if (!client.connected) await client.connect();
      const invoke = (request, requestSignal = signal) => client.invoke(request, undefined, { ...options, abortSignal: requestSignal });
      const dialogPages = new Map();
      async function findPrivatePeer(channelId) {
        const targetPeer = new Api.PeerChannel({ channelId });
        try {
          const cached = await client.session.getInputEntity(targetPeer);
          if (cached instanceof Api.InputPeerChannel) return cached;
        } catch {
          // the session only knows chats returned by earlier calls.
        }
        for (const folderId of [0, 1]) {
          if (!dialogPages.has(folderId)) {
            dialogPages.set(folderId, invoke(new Api.messages.GetDialogs({
              folderId, offsetDate: 0, offsetId: 0, offsetPeer: new Api.InputPeerEmpty(), limit: 100, hash: 0n,
            })));
          }
          const dialogs = await dialogPages.get(folderId);
          const chat = dialogs.chats?.find(item => item instanceof Api.Channel && String(item.id) === String(channelId));
          if (chat?.accessHash != null && !chat.min) return new Api.InputPeerChannel({ channelId: chat.id, accessHash: chat.accessHash });
        }
      }
      return await run(invoke, findPrivatePeer);
    } catch (error) {
      if (error instanceof FloodWaitError) {
        pauseLookups(error.seconds);
        throw new TelegramProblem('Telegram has temporarily limited lookups. Try again in ' + error.seconds + ' seconds.', 429, error.seconds);
      }
      if (error instanceof UnauthorizedError) {
        expired = true;
        await close();
        throw new TelegramProblem('Telegram ended this session. Select Configure Account (Top-Right).', 401);
      }
      if (['INVITE_SLUG_EMPTY', 'INVITE_SLUG_EXPIRED', 'INVITE_HASH_EMPTY', 'INVITE_HASH_EXPIRED', 'INVITE_HASH_INVALID'].includes(error.errorMessage)) {
        throw new TelegramProblem('Telegram says this folder or invite link is invalid or expired.', 400);
      }
      if (signal.aborted) throw new TelegramProblem('The Telegram lookup timed out or was canceled. Try again.', 504);
      throw new TelegramProblem('Could not complete the Telegram lookup. Check your connection and try again.', 502);
    }
  }

  async function refreshGroups(rows, signal) {
    return withTelegram(signal, async (invoke, findPrivatePeer) => {
      const checks = [];
      let retryAfter = 0;
      for (const row of rows) {
        if (signal.aborted) break;
        const info = {};
        try {
          await readStoredGroup(row, info, invoke, findPrivatePeer);
        } catch (error) {
          if (error instanceof UnauthorizedError) throw error;
          if (error instanceof FloodWaitError) {
            retryAfter = error.seconds;
            pauseLookups(retryAfter);
            if (hasPostingPermissions(info)) checks.push({ id: row.id, groupInfo: info });
            break;
          }
        }
        if (signal.aborted && !hasPostingPermissions(info)) break;
        checks.push({ id: row.id, groupInfo: info });
      }
      return { checks, retryAfter };
    });
  }

  return { refreshGroups, close, refreshRetryAfter: () => {
    const credentials = config();
    return credentials?.session === currentSession && !expired
      ? Math.max(0, Math.ceil((retryAt - Date.now()) / 1000)) : 0;
  }, connected: () => {
    const credentials = config();
    return Boolean(credentials && (!expired || credentials.session !== currentSession));
  } };
}


