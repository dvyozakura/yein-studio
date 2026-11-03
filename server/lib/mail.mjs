// Mail: DEV_MAIL=1 -> append a JSON line to Logs/mail.log; otherwise send with Resend's HTTP API.
import fs from 'node:fs';
import path from 'node:path';

export function createMailer(cfg, log = () => {}) {
  return async function sendMail({ to, subject, text, link = null, code = null }) {
    if (cfg.devMail) {
      fs.mkdirSync(path.dirname(cfg.mailLog), { recursive: true });
      const line = JSON.stringify({ time: new Date(cfg.now()).toISOString(), to, subject, link, code, text });
      fs.appendFileSync(cfg.mailLog, line + '\n', 'utf8');
      return { ok: true, dev: true };
    }
    if (!cfg.resendKey) {
      log('error', 'mail: RESEND_API_KEY is empty; mail not sent');
      return { ok: false };
    }
    try {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: cfg.mailFrom, to: [to], subject, text }),
        signal: AbortSignal.timeout(15000),
      });
      if (!r.ok) log('error', `mail: resend responded ${r.status}`);
      return { ok: r.ok };
    } catch (e) {
      log('error', `mail: send failed (${e?.name || 'error'})`);
      return { ok: false };
    }
  };
}
