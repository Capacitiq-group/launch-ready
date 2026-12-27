// Resend (resend.com) email delivery with the app's visual identity.

import { HttpError } from './http.ts';

export type EmailInput = {
  to: string;
  subject: string;
  html: string;
  text: string;
};

const COLORS = {
  background: '#FFF9F8',
  pink: '#F4E4EA',
  rose: '#C58BA2',
  text: '#403740',
  muted: '#897D87',
  white: '#FFFFFF',
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

/** Wraps content in the shared email layout. */
export function layout(opts: { preheader: string; heading: string; intro: string; body: string; footnote: string }): { html: string; text: string } {
  const { preheader, heading, intro, body, footnote } = opts;
  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background-color:${COLORS.background};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${COLORS.text};">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:${COLORS.background};padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:480px;">
            <tr>
              <td style="padding:0 0 20px 0;text-align:center;font-size:14px;letter-spacing:0.08em;text-transform:uppercase;color:${COLORS.rose};">
                Our Little Space &#9825;
              </td>
            </tr>
            <tr>
              <td style="background-color:${COLORS.white};border:1px solid ${COLORS.pink};border-radius:20px;padding:36px 32px;">
                <h1 style="margin:0 0 12px 0;font-size:24px;line-height:1.3;font-weight:600;">${escapeHtml(heading)}</h1>
                <p style="margin:0 0 20px 0;font-size:15px;line-height:1.6;color:${COLORS.muted};">${escapeHtml(intro)}</p>
                ${body}
                <p style="margin:24px 0 0 0;font-size:12px;line-height:1.6;color:${COLORS.muted};">${escapeHtml(footnote)}</p>
              </td>
            </tr>
            <tr>
              <td style="padding:20px 0 0 0;text-align:center;font-size:12px;color:${COLORS.muted};line-height:1.6;">
                A little corner of the internet, just for us.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
  return { html, text: `${heading}\n\n${intro}\n\n${body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()}\n\n${footnote}\n\nOur Little Space ♡\nA little corner of the internet, just for us.` };
}

export function button(url: string, label: string): string {
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
    <tr><td align="center" style="padding:8px 0 16px 0;">
      <a href="${escapeHtml(url)}" style="display:inline-block;background-color:${COLORS.rose};color:${COLORS.white};text-decoration:none;font-weight:600;font-size:15px;padding:14px 28px;border-radius:999px;">${escapeHtml(label)}</a>
    </td></tr>
    <tr><td align="center" style="font-size:12px;color:${COLORS.muted};line-height:1.6;">
      Or paste this link into your browser:<br>
      <span style="word-break:break-all;">${escapeHtml(url)}</span>
    </td></tr>
  </table>`;
}

export function invitationEmail(input: { to: string; inviterName: string; url: string }): EmailInput {
  const heading = "You're invited to Our Little Space";
  const intro = `${input.inviterName} has invited you to a private space shared by three people. Tap the button below to choose a password and step inside.`;
  const { html, text } = layout({
    preheader: `${input.inviterName} invited you to Our Little Space`,
    heading,
    intro,
    body: button(input.url, 'Join the space'),
    footnote: 'This invitation was meant for you personally. If you were not expecting it, you can safely ignore this email.',
  });
  return { to: input.to, subject: "You're invited to Our Little Space ♡", html, text };
}

export function recoveryEmail(input: { to: string; url: string }): EmailInput {
  const heading = 'Reset your password';
  const intro = 'We received a request to reset the password for your Our Little Space account. Choose a new password by following the link below.';
  const { html, text } = layout({
    preheader: 'Choose a new password for Our Little Space',
    heading,
    intro,
    body: button(input.url, 'Choose a new password'),
    footnote: "If you didn't ask for this, you can ignore this email — your password will stay the same.",
  });
  return { to: input.to, subject: 'Reset your password · Our Little Space', html, text };
}

/** Sends an email through the Resend HTTP API. */
export async function sendEmail(email: EmailInput): Promise<{ id: string }> {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  const from = Deno.env.get('RESEND_FROM_EMAIL') ?? 'Our Little Space <onboarding@resend.dev>';
  const baseUrl = Deno.env.get('RESEND_API_BASE_URL') ?? 'https://api.resend.com';
  if (!apiKey) throw new HttpError(500, 'email_not_configured', 'Email delivery is not configured (RESEND_API_KEY).');

  const res = await fetch(`${baseUrl}/emails`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from, to: [email.to], subject: email.subject, html: email.html, text: email.text }),
  });
  if (!res.ok) {
    const detail = await res.text();
    console.error('resend error', res.status, detail.slice(0, 500));
    throw new HttpError(502, 'email_failed', 'The email could not be sent. Please try again in a moment.');
  }
  const data = (await res.json()) as { id?: string };
  return { id: data.id ?? '' };
}
