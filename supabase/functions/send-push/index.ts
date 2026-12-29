// ============================================================================
// Edge Function: send-push
//
// Called by a database trigger when a row is added to public.notifications.
// Sends a web push to every subscription the recipient has registered.
//
// Environment:
//   VAPID_PUBLIC_KEY   — set in Lovable Cloud function secrets
//   VAPID_PRIVATE_KEY  — set in Lovable Cloud function secrets
//   VAPID_SUBJECT      — mailto:you@example.com
//   PUSH_WEBHOOK_SECRET — same value as 'push_webhook_secret' in Vault
// ============================================================================
import { corsHeaders, json, readJson } from '../_shared/http.ts';
import { serviceClient } from '../_shared/client.ts';
import webpush from 'npm:web-push@3.6.7';

const VAPID_PUBLIC = Deno.env.get('VAPID_PUBLIC_KEY') ?? '';
const VAPID_PRIVATE = Deno.env.get('VAPID_PRIVATE_KEY') ?? '';
const VAPID_SUBJECT = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:owner@example.com';
const WEBHOOK_SECRET = Deno.env.get('PUSH_WEBHOOK_SECRET') ?? '';

if (VAPID_PUBLIC && VAPID_PRIVATE) {
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE);
}

Deno.serve({ port: Number(Deno.env.get('PORT') ?? '8000') }, async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json(405, { code: 'method_not_allowed' });

  // Only the database may send pushes. Fails closed if the secret is not set.
  if (!WEBHOOK_SECRET || req.headers.get('x-push-secret') !== WEBHOOK_SECRET) {
    return json(401, { code: 'unauthorized' });
  }

  if (!VAPID_PUBLIC || !VAPID_PRIVATE) {
    return json(500, { code: 'vapid_missing', message: 'VAPID keys are not configured.' });
  }

  try {
    const body = await readJson(req);
    const recipientId = body.recipient_id as string | undefined;
    const title = (body.title as string | undefined) ?? 'Our Little Space ♡';
    const message = (body.body as string | undefined) ?? 'You have a new message.';
    const tag = (body.tag as string | undefined) ?? 'ols-message';
    const url = (body.url as string | undefined) ?? '/chat';

    if (!recipientId) return json(400, { code: 'recipient_required' });

    const admin = serviceClient();
    const { data: subscriptions, error } = await admin
      .from('push_subscriptions')
      .select('endpoint, p256dh, auth')
      .eq('user_id', recipientId);

    if (error) throw error;

    if (!subscriptions || subscriptions.length === 0) {
      return json(200, { sent: 0 });
    }

    const payload = JSON.stringify({ title, body: message, tag, url });

    const results = await Promise.allSettled(
      subscriptions.map((s) =>
        webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          payload
        )
      )
    );

    // Remove subscriptions that the push service rejected as gone.
    const staleEndpoints: string[] = [];
    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        const statusCode = (result.reason as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          staleEndpoints.push(subscriptions[index].endpoint);
        }
      }
    });

    if (staleEndpoints.length) {
      await admin.from('push_subscriptions').delete().in('endpoint', staleEndpoints);
    }

    return json(200, { sent: results.filter((r) => r.status === 'fulfilled').length });
  } catch (error) {
    console.error('send-push failed', error);
    return json(500, { code: 'server_error' });
  }
});
