// ============================================================================
// Edge Function: invite
//
// The only way an account can join the space. Called with the administrator's
// session (except for the one-time bootstrap, which uses a secret header).
//
//   POST { action: 'bootstrap', email, password, display_name }  + x-bootstrap-secret
//   POST { action: 'invite', email, display_name }
//   POST { action: 'resend', email }
//   POST { action: 'cancel', id }
//
// The three-member limit is enforced again by the database, so even a bug in
// this function cannot add a fourth person.
// ============================================================================
import { corsHeaders, HttpError, json, readJson, normalizeEmail, EMAIL_RE } from '../_shared/http.ts';
import { serviceClient, userClient } from '../_shared/client.ts';
import { invitationEmail, sendEmail } from '../_shared/resend.ts';

const MAX_MEMBERS = 3;

function appUrl(): string {
  const url = Deno.env.get('APP_URL')?.replace(/\/+$/, '');
  if (!url) throw new HttpError(500, 'app_url_missing', 'APP_URL is not configured for the Edge Function.');
  return url;
}

async function requireAdmin(req: Request) {
  const auth = req.headers.get('authorization') ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token) throw new HttpError(401, 'unauthorized', 'Please sign in.');

  const callerClient = userClient(token);
  const { data, error } = await callerClient.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, 'unauthorized', 'Your session is no longer valid.');

  const { data: role, error: roleError } = await callerClient
    .from('user_roles')
    .select('role')
    .eq('user_id', data.user.id)
    .eq('role', 'admin')
    .maybeSingle();
  if (roleError) throw roleError;
  if (!role) throw new HttpError(403, 'forbidden', 'Only the administrator can manage invitations.');

  const admin = serviceClient();
  const { data: member, error: memberError } = await admin
    .from('members')
    .select('user_id, display_name')
    .eq('user_id', data.user.id)
    .maybeSingle();
  if (memberError) throw memberError;
  if (!member) throw new HttpError(403, 'forbidden', 'Only space members can manage invitations.');
  return { userId: data.user.id as string, displayName: member.display_name as string };
}

async function seatCount(admin: ReturnType<typeof serviceClient>) {
  const { count, error } = await admin.from('members').select('user_id', { count: 'exact', head: true });
  if (error) throw error;
  return count ?? 0;
}

async function createInvitationLink(admin: ReturnType<typeof serviceClient>, email: string) {
  const { data, error } = await admin.auth.admin.generateLink({ type: 'invite', email });
  if (error) {
    console.error('generateLink failed', email, error.message);
    return null;
  }
  return data.properties.hashed_token;
}

async function bootstrap(req: Request, body: Record<string, unknown>) {
  const expected = Deno.env.get('BOOTSTRAP_SECRET');
  if (!expected) throw new HttpError(500, 'bootstrap_disabled', 'Bootstrap is not configured. Set BOOTSTRAP_SECRET first.');
  const given = req.headers.get('x-bootstrap-secret') ?? '';
  if (given !== expected) throw new HttpError(403, 'forbidden', 'Invalid bootstrap secret.');

  const email = normalizeEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';
  const displayName = typeof body.display_name === 'string' ? body.display_name.trim() : '';
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'invalid_email', 'Please provide a valid email address.');
  if (password.length < 8) throw new HttpError(400, 'weak_password', 'Password must be at least 8 characters.');
  if (displayName.length < 1 || displayName.length > 40) throw new HttpError(400, 'invalid_name', 'Display name must be 1 to 40 characters.');

  const admin = serviceClient();
  const { count, error: countError } = await admin.from('members').select('user_id', { count: 'exact', head: true }).eq('role', 'admin');
  if (countError) throw countError;
  if ((count ?? 0) > 0) throw new HttpError(409, 'already_bootstrapped', 'This space already has an administrator.');

  const { error: inviteError } = await admin
    .from('invitations')
    .insert({ email, display_name: displayName, role: 'admin', invited_by: null });
  if (inviteError) throw inviteError;

  const { data: created, error: userError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (userError) {
    await admin.from('invitations').delete().eq('email', email);
    console.error('bootstrap createUser failed', userError.message);
    throw new HttpError(502, 'auth_failed', 'The administrator account could not be created.');
  }

  await admin.from('invitations').update({ status: 'accepted', accepted_at: new Date().toISOString() }).eq('email', email);
  return json(200, { ok: true, user_id: created.user.id });
}

async function invite(req: Request, body: Record<string, unknown>, resend: boolean) {
  const adminUser = await requireAdmin(req);
  const admin = serviceClient();
  const email = normalizeEmail(body.email);
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'invalid_email', 'Please provide a valid email address.');

  const displayName = typeof body.display_name === 'string' ? body.display_name.trim() : '';
  if (!resend && (displayName.length < 1 || displayName.length > 40)) {
    throw new HttpError(400, 'invalid_name', 'Display name must be 1 to 40 characters.');
  }

  const { data: existing, error: existingError } = await admin.from('invitations').select('id, email, status, display_name').eq('email', email).maybeSingle();
  if (existingError) throw existingError;
  if (existing && existing.status === 'accepted') {
    throw new HttpError(409, 'already_member', 'This person is already a member of the space.');
  }
  if (resend && !existing) {
    throw new HttpError(404, 'not_found', 'No pending invitation for that address.');
  }
  if (!existing) {
    const seats = await seatCount(admin);
    if (seats >= MAX_MEMBERS) {
      throw new HttpError(409, 'space_full', 'This space is limited to three members.');
    }
    const { error: insertError } = await admin.from('invitations').insert({
      email,
      display_name: displayName,
      invited_by: adminUser.userId,
    });
    if (insertError) throw insertError;
  }

  const hashedToken = await createInvitationLink(admin, email);
  if (!hashedToken) {
    if (!existing) await admin.from('invitations').delete().eq('email', email);
    throw new HttpError(502, 'link_failed', 'The invitation could not be created. Please try again.');
  }

  const url = `${appUrl()}/join?token=${encodeURIComponent(hashedToken)}&type=invite`;
  await sendEmail(invitationEmail({ to: email, inviterName: adminUser.displayName, url }));

  const { data: invitation } = await admin.from('invitations').select('id, email, display_name, status, created_at').eq('email', email).single();
  return json(200, { ok: true, invitation });
}

async function cancel(req: Request, body: Record<string, unknown>) {
  await requireAdmin(req);
  const admin = serviceClient();
  const id = typeof body.id === 'string' ? body.id : '';
  if (!id) throw new HttpError(400, 'invalid_id', 'Invitation id is required.');

  const { data: invitation, error } = await admin.from('invitations').select('id, email, status').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!invitation) throw new HttpError(404, 'not_found', 'Invitation not found.');
  if (invitation.status !== 'pending') throw new HttpError(409, 'already_member', 'This invitation has already been accepted.');

  const { data: userId, error: lookupError } = await admin.rpc('service_user_id_by_email', { p_email: invitation.email });
  if (lookupError) throw lookupError;
  if (userId) {
    const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
    if (deleteError) {
      console.error('deleteUser failed', deleteError.message);
      throw new HttpError(502, 'delete_failed', 'The invited account could not be removed.');
    }
  }
  await admin.from('invitations').delete().eq('id', id);
  return json(200, { ok: true });
}

Deno.serve({ port: Number(Deno.env.get('PORT') ?? '8000') }, async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json(405, { code: 'method_not_allowed', message: 'Use POST.' });

  try {
    const body = await readJson(req);
    switch (body.action) {
      case 'bootstrap':
        return await bootstrap(req, body);
      case 'invite':
        return await invite(req, body, false);
      case 'resend':
        return await invite(req, body, true);
      case 'cancel':
        return await cancel(req, body);
      default:
        return json(400, { code: 'invalid_action', message: 'Unknown action.' });
    }
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { code: e.code, message: e.message });
    console.error('invite function error', e instanceof Error ? e.stack : JSON.stringify(e), (e as { cause?: unknown }).cause);
    return json(500, { code: 'unexpected_error', message: 'Something went wrong. Please try again.' });
  }
});
