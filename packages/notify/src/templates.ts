/**
 * Branded HTML email templates. The design system in miniature: forest-ink header, cream
 * body, one meadow action. Email clients don't load web fonts and strip <style>, so
 * everything is tables + inline styles with system font stacks — Impact/Arial Narrow stand
 * in for the condensed display face. User-supplied strings are always escaped.
 */

export interface EmailContent {
  subject: string;
  text: string;
  html: string;
}

const INK = '#122315'; // green-900
const PAPER = '#F3EDE4'; // cream-100
const MEADOW = '#4ED44A'; // lime-500: the only action colour
const PINK = '#E85DC8'; // one highlight word per email
const SAGE = '#4A5A4D'; // muted text on light
const MOSS = '#8A978C';
const MIST = '#9FB3A2'; // muted text on dark
const LINE = '#E1D9CB';
const CEDI = '#C2281C';
const GREEN_TEXT = '#1F7A1B'; // green on light surfaces

const DISPLAY = `Anton, Impact, 'Haettenschweiler', 'Arial Narrow Bold', sans-serif`;
const BODY_FONT = `'DM Sans', -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif`;
const MONO = `'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace`;

/** Public origin that serves /brand/email/*. Without it, emails fall back to a text wordmark. */
const assetBase = (): string => (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || '').replace(/\/$/, '');

const esc = (v: string): string =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

type EmailArt = 'state-success-sent' | 'state-verify-email' | 'state-lock-pin' | 'feature-send-money' | 'state-error';

interface WrapperOptions {
  preheader: string;
  heading: string;
  /** Rows between the heading and the CTA. Already-escaped HTML. */
  body: string;
  cta?: { label: string; url: string; note?: string };
  footerNote?: string;
  /** Illustration shown at the top of the white body (needs a public origin). */
  art?: EmailArt;
}

/** Heading with its last word on a pink marker, the way the brand sets headlines. */
function headingHtml(heading: string): string {
  const words = esc(heading).split(' ');
  if (words.length < 2) return words.join(' ');
  const last = words.pop() as string;
  return `${words.join(' ')} <span style="background:${PINK};color:${PAPER};padding:0 8px;border-radius:6px;">${last}</span>`;
}

function wrap(opts: WrapperOptions): string {
  const base = assetBase();
  const cta = opts.cta
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 0;">
         <tr>
           <td bgcolor="${MEADOW}" style="border-radius:999px;">
             <a href="${opts.cta.url}" style="display:inline-block;padding:18px 36px;font-family:${BODY_FONT};font-size:16px;font-weight:700;line-height:1;text-decoration:none;color:${INK};border-radius:999px;">${esc(opts.cta.label)}</a>
           </td>
         </tr>
       </table>
       ${
         opts.cta.note
           ? `<p style="margin:14px 0 0;font-family:${BODY_FONT};font-size:12px;line-height:1.5;color:${SAGE};">${opts.cta.note}</p>`
           : ''
       }`
    : '';

  const logo = base
    ? `<img src="${base}/brand/email/logo-cream.png" height="32" alt="sencheq" style="display:block;border:0;height:32px;width:auto;">`
    : `<span style="font-family:${DISPLAY};font-size:28px;color:${PAPER};letter-spacing:.01em;text-transform:lowercase;">sencheq</span><span style="font-family:${DISPLAY};font-size:28px;color:${MEADOW};">.</span>`;
  const swoosh = base
    ? `<tr><td bgcolor="${INK}" style="background-color:${INK};"><img src="${base}/brand/email/swoosh-band.png" width="600" alt="" style="display:block;width:100%;height:auto;border:0;"></td></tr>`
    : '';
  const art =
    base && opts.art
      ? `<img src="${base}/brand/email/${opts.art}.png" width="200" alt="" style="display:block;margin:0 auto 20px;border:0;max-width:100%;height:auto;">`
      : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light only">
  <meta name="supported-color-schemes" content="light only">
  <title>${esc(opts.heading)}</title>
  <link href="https://fonts.googleapis.com/css2?family=Anton&family=DM+Sans:wght@400;500;700&display=swap" rel="stylesheet">
  <style>@media (max-width:620px){.w{width:100%!important}.p{padding:28px 20px!important}.h{font-size:44px!important}}</style>
</head>
<body style="margin:0;padding:0;background:${PAPER};-webkit-text-size-adjust:100%;">
  <span style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;color:${PAPER};">${esc(opts.preheader)}</span>
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="${PAPER}" style="background:${PAPER};">
    <tr>
      <td align="center" style="padding:24px 12px;">
        <table role="presentation" class="w" cellpadding="0" cellspacing="0" border="0" width="600" style="width:600px;max-width:600px;border-collapse:collapse;">
          <tr>
            <td class="p" bgcolor="${INK}" style="background-color:${INK};border-radius:28px 28px 0 0;padding:28px 40px;">${logo}</td>
          </tr>
          <tr>
            <td class="p" bgcolor="${INK}" style="background-color:${INK};padding:0 40px 36px;">
              <div class="h" style="font-family:${DISPLAY};font-weight:400;font-size:52px;line-height:1.14;letter-spacing:.005em;text-transform:uppercase;color:${PAPER};">${headingHtml(opts.heading)}</div>
            </td>
          </tr>
          ${swoosh}
          <tr>
            <td class="p" bgcolor="#FFFFFF" style="background-color:#FFFFFF;padding:40px;">
              ${art}
              <div style="font-family:${BODY_FONT};font-size:16px;line-height:1.6;color:${INK};">
                ${opts.body}
              </div>
              ${cta}
            </td>
          </tr>
          <tr>
            <td class="p" bgcolor="${INK}" style="background-color:${INK};border-radius:0 0 28px 28px;padding:28px 40px;">
              <p style="margin:0 0 8px;font-family:${BODY_FONT};font-size:12px;line-height:1.6;color:${MIST};">
                ${opts.footerNote ?? 'If you can send a message, you can send money.'}
              </p>
              <p style="margin:0;font-family:${BODY_FONT};font-size:12px;line-height:1.6;color:${MIST};">
                Sent by sencheq. You are receiving this because someone used your email address. No reply is monitored. sencheq is not a bank.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function para(html: string): string {
  return `<p style="margin:0 0 16px;">${html}</p>`;
}

function detailTable(rows: { label: string; value: string; mono?: boolean }[]): string {
  const trs = rows
    .map(
      (r) => `<tr>
        <td style="padding:12px 0;border-bottom:1px solid ${LINE};font-family:${BODY_FONT};font-size:15px;line-height:1.4;color:${SAGE};white-space:nowrap;padding-right:16px;">${esc(r.label)}</td>
        <td align="right" style="padding:12px 0;border-bottom:1px solid ${LINE};font-family:${r.mono ? MONO : BODY_FONT};font-size:15px;line-height:1.4;font-weight:700;color:${INK};text-align:right;">${r.value}</td>
      </tr>`
    )
    .join('');
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:8px 0 4px;">${trs}</table>`;
}

/* -------------------------------------------------------------------------- OTP */

export function otpEmail(params: {
  code: string;
  purpose: 'sign in to sencheq' | 'claim your cheque' | 'claim your giveaway';
  minutes?: number;
}): EmailContent {
  const { code, purpose, minutes = 5 } = params;
  const digits = code
    .split('')
    .map((d) => `<td style="padding:0 6px;"><span style="display:inline-block;min-width:48px;padding:12px 0;background:${PAPER};border:1.5px solid ${LINE};border-radius:16px;font-family:${DISPLAY};font-size:34px;font-weight:400;letter-spacing:.1em;color:${INK};text-align:center;">${esc(d)}</span></td>`)
    .join('');
  const html = wrap({
    preheader: `Your code is ${code} — it expires in ${minutes} minutes.`,
    heading: purpose === 'sign in to sencheq' ? 'Enter your code.' : 'One code to claim.',
    art: 'state-verify-email',
    body: `
      ${para(`Use this code to ${esc(purpose)}. It expires in <strong>${minutes} minutes</strong>.`)}
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:24px 0;"><tr>${digits}</tr></table>
      <p style="margin:0;font-size:13px;color:${MOSS};">Never share this code — not with support, not with anyone. A sencheq cheque needs nothing but its link.</p>
    `,
  });
  return {
    subject: `Your sencheq code: ${code}`,
    text: `Your verification code is ${code}. It expires in ${minutes} minutes. Do not share it.`,
    html,
  };
}

/* ------------------------------------------------------------- recipient: new cheque */

export function chequeReceivedEmail(params: {
  payeeName: string;
  senderName?: string | null;
  amount: string;
  currency: string;
  note?: string | null;
  code?: string | null;
  claimUrl: string;
}): EmailContent {
  const { payeeName, senderName, amount, currency, note, code, claimUrl } = params;
  const from = senderName ? esc(senderName) : 'Someone';
  const greeting = payeeName ? `Hi <strong>${esc(payeeName.split(' ')[0])}</strong>! ` : '';
  const html = wrap({
    preheader: `${from} sent you ${amount} — open the link to claim it.`,
    heading: 'A cheque for you.',
    art: 'feature-send-money',
    body: `
      ${para(`${greeting}<strong>${from}</strong> sent you a cheque for <strong>${esc(amount)} ${esc(currency)}</strong>.`)}
      ${para('There is nothing to sign up for and no app to install. Open the link, choose where the money goes — a USDC wallet today, local cash-out where available — and it is yours.')}
      ${detailTable([
        ...(code ? [{ label: 'Cheque №', value: esc(code), mono: true }] : []),
        { label: 'Amount', value: `${esc(amount)} ${esc(currency)}` },
        ...(note ? [{ label: 'Note', value: esc(note) }] : []),
      ])}
    `,
    cta: {
      label: 'Claim your cheque',
      url: claimUrl,
      note: 'Anyone who holds this link can claim the cheque — if you were not expecting it, ignore this email and the cheque returns to the sender when it expires.',
    },
  });
  return {
    subject: `${from} sent you a sencheq cheque (${amount} ${currency})`,
    text: `You have received ${amount} ${currency}${senderName ? ` from ${senderName}` : ''}.${code ? `\nCheque #: ${code}` : ''}${note ? `\nNote: "${note}"` : ''}\n\nOpen the link to claim it: ${claimUrl}`,
    html,
  };
}

/* ------------------------------------------------------------------ settled / refunded */

export function chequePaidSenderEmail(params: {
  code: string;
  payeeName: string;
  amount: string;
  chain?: string | null;
  explorerUrl?: string | null;
}): EmailContent {
  const { code, payeeName, amount, chain, explorerUrl } = params;
  const chainStr = chain ? ` on ${esc(chain)}` : '';
  const html = wrap({
    preheader: `Cheque ${code} for ${amount} has been paid to ${payeeName}.`,
    heading: 'Cheque paid.',
    art: 'state-success-sent',
    body: `
      ${para(`Your cheque <strong>${esc(code)}</strong> for <strong>${esc(amount)}</strong> has been claimed and paid${chainStr} to <strong>${esc(payeeName)}</strong>.`)}
      ${detailTable([
        { label: 'Cheque №', value: esc(code), mono: true },
        { label: 'Amount', value: esc(amount) },
        { label: 'Paid to', value: esc(payeeName) },
        ...(chain ? [{ label: 'Delivered on', value: esc(chain) }] : []),
      ])}
      ${explorerUrl ? para(`<a href="${explorerUrl}" style="color:${GREEN_TEXT};">View your receipt →</a>`) : ''}
    `,
  });
  return {
    subject: `Cheque ${code} paid to ${payeeName}`,
    text: `Your cheque ${code} for ${amount} to ${payeeName} has been claimed and paid${chain ? ` on ${chain}` : ''}.${explorerUrl ? `\nReceipt: ${explorerUrl}` : ''}`,
    html,
  };
}

export function chequePaidPayeeEmail(params: {
  code: string;
  amount: string;
  chain?: string | null;
  explorerUrl?: string | null;
}): EmailContent {
  const { code, amount, chain, explorerUrl } = params;
  const chainStr = chain ? ` on ${esc(chain)}` : '';
  const html = wrap({
    preheader: `${amount} has arrived — cheque ${code} is paid.`,
    heading: 'Money delivered.',
    art: 'state-success-sent',
    body: `
      ${para(`Cheque <strong>${esc(code)}</strong> for <strong>${esc(amount)}</strong> has been delivered${chainStr}. Check your wallet — it is yours.`)}
      ${detailTable([
        { label: 'Cheque №', value: esc(code), mono: true },
        { label: 'Amount', value: esc(amount) },
        ...(chain ? [{ label: 'Delivered on', value: esc(chain) }] : []),
      ])}
      ${explorerUrl ? para(`<a href="${explorerUrl}" style="color:${GREEN_TEXT};">View your receipt →</a>`) : ''}
    `,
  });
  return {
    subject: `Your sencheq payout (${amount}) has arrived`,
    text: `Your cheque ${code} for ${amount} has been delivered${chain ? ` on ${chain}` : ''}.${explorerUrl ? `\nReceipt: ${explorerUrl}` : ''}`,
    html,
  };
}

export function chequeRefundedEmail(params: { code: string; payeeName: string; amount: string }): EmailContent {
  const { code, payeeName, amount } = params;
  const html = wrap({
    preheader: `Cheque ${code} expired unclaimed — ${amount} returned to your wallet.`,
    heading: 'Returned to you.',
    art: 'state-lock-pin',
    body: `
      ${para(`Your cheque <strong>${esc(code)}</strong> for <strong>${esc(amount)}</strong> to <strong>${esc(payeeName)}</strong> expired without being claimed. The full amount has been refunded to the wallet that funded it — no action needed.`)}
      ${para(`You can always issue a fresh cheque from <strong style="color:${INK};">your dashboard</strong> if you still want to send it.`)}
      ${detailTable([
        { label: 'Cheque №', value: esc(code), mono: true },
        { label: 'Amount', value: esc(amount) },
        { label: 'Status', value: `<span style="color:${CEDI};">Refunded</span>` },
      ])}
    `,
  });
  return {
    subject: `Cheque ${code} expired and refunded`,
    text: `Your cheque ${code} for ${amount} to ${payeeName} expired unclaimed and has been refunded to the funding wallet.`,
    html,
  };
}


/* ------------------------------------------------------------ admin dashboard accounts */

const ROLE_LABEL: Record<string, string> = { super_admin: 'super admin', admin: 'admin', viewer: 'viewer' };

/** Sent when a super admin adds someone to the admin dashboard. `url` is a one-time link. */
export function adminInviteEmail(params: {
  name: string;
  role: string;
  invitedBy: string;
  url: string;
  hours: number;
}): EmailContent {
  const { name, role, invitedBy, url, hours } = params;
  const roleLabel = ROLE_LABEL[role] ?? role;
  const html = wrap({
    preheader: `${invitedBy} added you to the sencheq admin dashboard. The link works once and expires in ${hours} hours.`,
    heading: 'You are in.',
    art: 'state-lock-pin',
    body: `
      ${para(`Hi <strong>${esc(name.split(' ')[0] || name)}</strong>, <strong>${esc(invitedBy)}</strong> added you to the sencheq admin dashboard as ${/^[aeiou]/i.test(roleLabel) ? 'an' : 'a'} <strong>${esc(roleLabel)}</strong>.`)}
      ${para(`Choose a password to finish. You will land straight in the dashboard.`)}
    `,
    cta: {
      label: 'Set my password',
      url,
      note: `This link works <strong>once</strong> and expires in ${hours} hours. If the button does not work, paste this into your browser:<br><span style="font-family:${MONO};word-break:break-all;">${esc(url)}</span>`,
    },
    footerNote: 'Did not expect this? Ignore this email. No account is active until the link is used.',
  });
  return {
    subject: 'You have been added to the sencheq admin dashboard',
    text: `Hi ${name}, ${invitedBy} added you to the sencheq admin dashboard as ${roleLabel}.\n\nSet your password (one-time link, expires in ${hours} hours):\n${url}\n\nDid not expect this? Ignore this email.`,
    html,
  };
}

/** Sent for "forgot password" on the admin dashboard. */
export function adminPasswordResetEmail(params: { name: string; url: string; minutes: number }): EmailContent {
  const { name, url, minutes } = params;
  const html = wrap({
    preheader: `Reset your sencheq admin password. The link works once and expires in ${minutes} minutes.`,
    heading: 'Reset your password.',
    art: 'state-verify-email',
    body: `
      ${para(`Hi <strong>${esc(name.split(' ')[0] || name)}</strong>, we got a request to reset your sencheq admin password.`)}
      ${para(`Use the button below to choose a new one. Your current password keeps working until you do.`)}
    `,
    cta: {
      label: 'Choose a new password',
      url,
      note: `This link works <strong>once</strong> and expires in ${minutes} minutes. If the button does not work, paste this into your browser:<br><span style="font-family:${MONO};word-break:break-all;">${esc(url)}</span>`,
    },
    footerNote: 'Did not ask for this? Ignore this email. Your password has not changed.',
  });
  return {
    subject: 'Reset your sencheq admin password',
    text: `Hi ${name}, use this one-time link to choose a new sencheq admin password (expires in ${minutes} minutes):\n${url}\n\nDid not ask for this? Ignore this email.`,
    html,
  };
}
