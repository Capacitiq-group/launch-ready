// ============================================================================
// Edge Function: recover
//
// Password recovery for existing members, delivered through Resend.
//   POST { email }
//
// Always answers with the same generic message so the endpoint can't be used
// to discover which addresses belong to the space. Sends are rate limited
// per address and per client.
// ============================================================================
import { corsHeaders, HttpError, json, readJson, normalizeEmail, EMAIL_RE } from '../_shared/http.ts';
import { serviceClient } from '../_shared/client.ts';
import { recoveryEmail, sendEmail } from '../_shared/resend.ts';

const GENERIC_MESSAGE = 'If that address belongs to a member, a reset link is on its way.';
const MAX_PER_EMAIL_PER_HOUR = 3;
const MAX_PER_IP_PER_HOUR = 12;

function appUrl(): string {
  const url = Deno.env.get('APP_URL')?.replace(/\/+$/, '');
  if (!url) throw new HttpError(500, 'app_url_missing', 'APP_URL is not configured for the Edge Function.');
  return url;
}

function clientIp(req: Request): string {
  return req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'unknown';
}

Deno.serve({ port: Number(Deno.env.get('PORT') ?? '8000') }, async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json(405, { code: 'method_not_allowed', message: 'Use POST.' });

  try {
    const body = await readJson(req);
    const email = normalizeEmail(body.email);
    if (!EMAIL_RE.test(email)) return json(400, { code: 'invalid_email', message: 'Please enter a valid email address.' });

    const admin = serviceClient();
    const ip = clientIp(req);
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();

    const { count: ipCount, error: ipError } = await admin
      .from('email_logs')
      .select('id', { count: 'exact', head: true })
      .eq('ip', ip)
      .gte('created_at', oneHourAgo);
    if (ipError) throw ipError;
    if ((ipCount ?? 0) >= MAX_PER_IP_PER_HOUR) {
      return json(429, { code: 'too_many_requests', message: 'Too many requests. Please try again later.' });
    }

    const { count: emailCount, error: emailError } = await admin
      .from('email_logs')
      .select('id', { count: 'exact', head: true })
      .eq('email', email)
      .gte('created_at', oneHourAgo);
    if (emailError) throw emailError;
    const limited = (emailCount ?? 0) >= MAX_PER_EMAIL_PER_HOUR;

    const { data: exists, error: existsError } = await admin.rpc('service_email_exists', { p_email: email });
    if (existsError) throw existsError;

    if (exists && !limited) {
      const { data, error } = await admin.auth.admin.generateLink({ type: 'recovery', email });
      if (error) {
        console.error('generateLink failed', error.message);
        throw new HttpError(502, 'link_failed', 'The reset link could not be created. Please try again.');
      }
      const url = `${appUrl()}/reset-password?token=${encodeURIComponent(data.properties.hashed_token)}`;
      await sendEmail(recoveryEmail({ to: email, url }));
      await admin.from('email_logs').insert({ email, ip, kind: 'recovery' });
    }

    return json(200, { ok: true, message: GENERIC_MESSAGE });
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { code: e.code, message: e.message });
    console.error('recover function error', e instanceof Error ? e.stack : JSON.stringify(e), (e as { cause?: unknown }).cause);
    return json(500, { code: 'unexpected_error', message: GENERIC_MESSAGE });
  }
});
