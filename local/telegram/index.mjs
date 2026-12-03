import { createAccountConfiguration } from './account.mjs';
import { createTelegramPermissions, TelegramProblem } from './telegram.mjs';
import { removeTelegramSession, saveTelegramSession } from './session-file.mjs';

// keep account changes and permission checks from running over each other
export function createTelegramApi(path, collections, {
  telegram = createTelegramPermissions(path),
  account = createAccountConfiguration({
    saveSession: (credentials, options) => saveTelegramSession(credentials, { ...options, path }),
    removeSession: () => removeTelegramSession(path),
  }),
} = {}) {
  let checking = false;
  let changingAccount = false;

  const status = () => ({
    configured: telegram.connected(),
    retryAfter: telegram.refreshRetryAfter(),
  });

  return {
    status,
    async configure(body, signal) {
      const changesSession = body.action === 'confirm' || body.action === 'sign-out';
      if (changesSession && (checking || changingAccount)) {
        throw new TelegramProblem('Wait for the current Telegram check to finish.', 409);
      }
      if (changesSession) changingAccount = true;
      try {
        const result = await account.handle(body, signal);
        if (result.stage === 'signed-out') await telegram.close().catch(() => {});
        return result;
      } finally {
        if (changesSession) changingAccount = false;
      }
    },
    async refresh(body, signal) {
      if (!telegram.connected()) {
        throw new TelegramProblem('Telegram API Setup Required. Select Configure Account (Top-Right).', 401);
      }
      const secondsLeft = telegram.refreshRetryAfter();
      if (secondsLeft > 0) {
        throw new TelegramProblem('Telegram paused permission checks.', 429, secondsLeft);
      }
      if (checking || changingAccount) throw new TelegramProblem('Wait for the current Telegram check to finish.', 409);
      if (!['added', 'saved'].includes(body.folder) || !Array.isArray(body.keys) || !body.keys.length ||
          body.keys.length > 5 || body.keys.some(key => typeof key !== 'string' || key.length > 10000)) {
        throw new TelegramProblem('Choose up to five groups from Added Folder or Saved Folder.', 400);
      }
      const links = collections.permissionCandidates(body.folder, body.keys);
      if (!links.size) return { ...status(), completedLinks: [], entries: collections.list() };

      checking = true;
      try {
        const rows = [...links].map(([key, link]) => ({ id: 'link:' + key, link }));
        const { checks, retryAfter } = await telegram.refreshGroups(rows, signal);
        collections.savePermissions(checks.map(check => ({ ...check, id: check.id.slice(5) })));
        return { configured: true, entries: collections.list(), completedLinks: checks.map(check => check.id.slice(5)), incomplete: signal.aborted, retryAfter };
      } finally {
        checking = false;
      }
    },
    async close() {
      await Promise.allSettled([telegram.close(), account.close()]);
    },
  };
}


