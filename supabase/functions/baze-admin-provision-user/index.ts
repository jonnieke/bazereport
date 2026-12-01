import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.117.3';

const allowedOrigins = new Set([
  'https://bazereport.app',
  'https://www.bazereport.app',
]);

function isOriginAllowed(origin: string): boolean {
  if (!origin) return true;
  if (allowedOrigins.has(origin)) return true;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;
  const extra = (Deno.env.get('ALLOWED_ORIGINS') ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  return extra.includes(origin);
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get('origin') ?? '';
  if (!isOriginAllowed(origin)) return new Response('Origin not allowed', { status: 403 });
  const corsHeaders = {
    ...(origin ? { 'Access-Control-Allow-Origin': origin } : {}),
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return Response.json({ error: 'Method not allowed.' }, { status: 405, headers: corsHeaders });

  try {
    const url = Deno.env.get('SUPABASE_URL');
    const serviceKey = Deno.env.get('SUPABASE_SECRET_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const publishableKeysRaw = Deno.env.get('SUPABASE_PUBLISHABLE_KEYS');
    const publishableKey = publishableKeysRaw ? JSON.parse(publishableKeysRaw).default as string : Deno.env.get('SUPABASE_ANON_KEY');
    if (!url || !serviceKey || !publishableKey) throw new Error('Supabase function keys are not configured.');

    const authorization = request.headers.get('authorization');
    const accessToken = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!accessToken) return Response.json({ error: 'Sign in as a workspace administrator.' }, { status: 401, headers: corsHeaders });

    const { email, password, access_role, workspace_id } = await request.json();
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) throw new Error('Enter a valid work email address.');
    if (typeof password !== 'string' || password.length < 12) throw new Error('Use a password with at least 12 characters.');
    if (access_role !== 'admin' && access_role !== 'editor' && access_role !== 'view_only') throw new Error('Choose Administrator, Editor, or View only access.');
    if (typeof workspace_id !== 'string' || !/^[0-9a-f-]{36}$/i.test(workspace_id)) throw new Error('Workspace could not be verified.');

    const userClient = createClient(url, publishableKey, {
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const serviceClient = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: { user: actor }, error: actorError } = await userClient.auth.getUser(accessToken);
    if (actorError || !actor) return Response.json({ error: 'Your sign-in has expired. Sign in again.' }, { status: 401, headers: corsHeaders });
    const { data: membership, error: membershipError } = await serviceClient
      .from('baze_workspace_members').select('role').eq('workspace_id', workspace_id).eq('user_id', actor.id).maybeSingle();
    if (membershipError) throw membershipError;
    if (membership?.role !== 'admin') return Response.json({ error: 'Administrator access is required.' }, { status: 403, headers: corsHeaders });

    const { error: authError } = await serviceClient.auth.admin.createUser({
      email: normalizedEmail,
      password,
      email_confirm: true,
    });
    if (authError) {
      const msg = authError.message.toLowerCase();
      if (msg.includes('already') || msg.includes('registered') || msg.includes('exists') || authError.status === 422) {
        return Response.json(
          {
            error:
              'An account with this email already exists. Save their access role without creating a new account, and have them sign in or use password reset.',
          },
          { status: 409, headers: corsHeaders }
        );
      }
      throw authError;
    }

    // Save the email allowlist and Baze role using the caller's JWT so the database
    // RPC repeats its own administrator check.
    const { error: roleError } = await userClient.rpc('baze_provision_workspace_access', {
      workspace_id,
      member_email: normalizedEmail,
      access_role,
    });
    if (roleError) throw roleError;

    return Response.json({ ok: true }, { status: 200, headers: corsHeaders });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Account could not be provisioned.';
    return Response.json({ error: message }, { status: 400, headers: corsHeaders });
  }
});
