'use client';

import { useEffect } from 'react';
import { requestTelegram } from '@/lib/telegram-api';
import { setupAccountDialog } from './account.js';

// the local app only needs a telegram login for permission checks
export function TelegramAccount({ configured, onAccountChanged }: {
  configured: boolean;
  onAccountChanged: (configured: boolean) => void;
}) {
  useEffect(() => setupAccountDialog(requestTelegram, onAccountChanged), [onAccountChanged]);

  return <div className="account-control">
    <span className="connection" id="connection" data-ready={configured}>{configured ? 'Account configured' : 'Telegram account optional'}</span>
    <button type="button" id="reconfigure-account" className="quiet-button">{configured ? 'Reconfigure Account' : 'Configure Account'}</button>
    <dialog id="account-dialog" className="account-dialog" aria-labelledby="account-title" aria-describedby="account-instructions">
      <div className="account-dialog-head">
        <h2 id="account-title">Configure Account</h2>
        <button type="button" id="account-sign-out" className="quiet-button danger" hidden>Sign Out</button>
      </div>
      <p id="account-instructions"></p>
      <form id="account-form" method="dialog" autoComplete="off">
        <div id="account-credentials" className="account-fields">
          <p className="account-guide">Open <a href="https://my.telegram.org/" target="_blank" rel="noopener noreferrer">my.telegram.org</a>, sign in, and choose <strong>API development tools</strong> to get your App API ID and API hash.</p>
          <label htmlFor="account-api-id">API ID
            <input id="account-api-id" type="text" inputMode="numeric" pattern="[0-9]{1,10}" maxLength={10} required />
          </label>
          <label htmlFor="account-api-hash">API hash
            <span className="hash-field">
              <input id="account-api-hash" type="password" minLength={32} maxLength={32} pattern="[A-Fa-f0-9]{32}" aria-describedby="account-hash-count" required />
              <span id="account-hash-mask" className="hash-mask" aria-hidden="true"></span>
              <span id="account-hash-count" className="hash-count">0/32</span>
            </span>
          </label>
          <div className="account-phone-fields">
            <label htmlFor="account-country">Country code
              <select id="account-country" required></select>
            </label>
            <label htmlFor="account-phone">Mobile number
              <input id="account-phone" type="tel" maxLength={32} placeholder="9123456789" autoComplete="off" required />
            </label>
          </div>
        </div>
        <label htmlFor="account-code" id="account-code-field" hidden>Authentication code
          <input id="account-code" type="text" maxLength={120} autoComplete="one-time-code" spellCheck={false} disabled required />
        </label>
        <label htmlFor="account-password" id="account-password-field" hidden>Two-step verification password
          <input id="account-password" type="password" maxLength={512} disabled required />
        </label>
        <div className="account-feedback" id="account-feedback" role="status"></div>
        <div className="dialog-actions">
          <button type="button" id="account-close" className="quiet-button">Close</button>
          <button type="submit" id="account-submit" className="primary-button">Send OTP</button>
        </div>
      </form>
    </dialog>
    <dialog id="account-sign-out-dialog" className="sign-out-dialog" aria-labelledby="account-sign-out-title">
      <form method="dialog">
        <h2 id="account-sign-out-title">Sign out of DEX tokens TG Scanner?</h2>
        <p>Your folders will still be available.</p>
        <div className="dialog-actions">
          <button type="submit" value="cancel" className="quiet-button" autoFocus>Cancel</button>
          <button type="submit" value="sign-out" className="quiet-button danger">Sign Out</button>
        </div>
      </form>
    </dialog>
  </div>;
}


