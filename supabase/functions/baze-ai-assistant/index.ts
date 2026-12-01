import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.117.3';

const allowedOrigins = new Set([
  'https://bazereport.app',
  'https://www.bazereport.app',
]);

const VALID_TABS = new Set([
  'overview',
  'imports',
  'revenues',
  'reconcile',
  'reports',
  'statements',
  'payments',
  'close',
  'analytics',
  'summaries',
  'history',
  'catalog',
  'access',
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

function buildServerSystemInstruction(currentTab: string | undefined, workspaceSummary: unknown): string {
  const safeTab = currentTab && VALID_TABS.has(currentTab) ? currentTab : 'overview';
  const summaryJson = workspaceSummary ? JSON.stringify(workspaceSummary) : '{}';
  return `You are the Baze Platform Navigator & AI Analyst for Baze Video Analytics & Revenue Share Dashboard.
Your job is to guide users through all features of the platform, answer questions using the LIVE workspace snapshot below, and provide clickable navigation actions.

LIVE WORKSPACE SNAPSHOT:
- Current Screen: ${safeTab}
- Summary Data: ${summaryJson}

AVAILABLE PLATFORM SCREENS (use exact 'tab' IDs in actions):
- "overview": Workspace Overview
- "imports": 1. Uploaded Consumption Reports (upload CSVs)
- "revenues": 2. Monthly Revenue Pools (enter KES pool)
- "reconcile": 3. Content Ownership Reconciliation (assign unassigned titles)
- "reports": 4. Provider Performance & Statements (itemized earnings, save statement, export CSV)
- "statements": 5. Saved Statements Register (frozen statements, download PDF)
- "payments": 6. Provider Payment Tracker (KES 1,000 threshold, mark months Paid/Unpaid)
- "close": 7. Monthly Close Checklist (5-step governance checklist)
- "analytics": Performance Analytics & Creator Advisory
- "summaries": Monthly Revenue Summaries
- "history": Recorded Workbook Actuals (Jul 2021 - Aug 2026)
- "catalog": Manage Providers & Titles Catalog
- "access": Workspace Access & Team Roles

Return ONLY a valid JSON object with this exact shape:
{
  "headline": "Short, direct answer headline",
  "body": "Clear, helpful explanation referencing exact numbers and screen names",
  "bullets": ["Actionable step or insight 1", "Actionable step or insight 2"],
  "tip": "Optional helpful pro-tip",
  "actions": [
    { "label": "Button text", "tab": "analytics", "providerId": "optional-provider-id" }
  ]
}`;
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
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed.' }, { status: 405, headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const publishableKeysRaw = Deno.env.get('SUPABASE_PUBLISHABLE_KEYS');
    const publishableKey = publishableKeysRaw
      ? (JSON.parse(publishableKeysRaw).default as string)
      : Deno.env.get('SUPABASE_ANON_KEY');
    if (!supabaseUrl || !publishableKey) {
      return Response.json({ error: 'Supabase function keys are not configured.' }, { status: 503, headers: corsHeaders });
    }

    const authorization = request.headers.get('authorization');
    const accessToken = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
    if (!accessToken) {
      return Response.json({ error: 'Authentication required.' }, { status: 401, headers: corsHeaders });
    }

    const userClient = createClient(supabaseUrl, publishableKey, {
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: userError } = await userClient.auth.getUser(accessToken);
    if (userError || !user) {
      return Response.json({ error: 'Invalid or expired session.' }, { status: 401, headers: corsHeaders });
    }

    const geminiKey = Deno.env.get('GEMINI_API_KEY') ?? Deno.env.get('GOOGLE_API_KEY');
    if (!geminiKey) {
      return Response.json(
        { error: 'GEMINI_API_KEY is not configured in Supabase Edge Function secrets.' },
        { status: 501, headers: corsHeaders }
      );
    }

    const { prompt, currentTab, workspaceSummary, workspace_id } = await request.json();
    if (typeof workspace_id === 'string' && workspace_id) {
      if (!/^[0-9a-f-]{36}$/i.test(workspace_id)) {
        return Response.json({ error: 'Invalid workspace identifier.' }, { status: 400, headers: corsHeaders });
      }
      const { data: membership, error: membershipError } = await userClient
        .from('baze_workspace_members')
        .select('role')
        .eq('workspace_id', workspace_id)
        .eq('user_id', user.id)
        .maybeSingle();
      if (membershipError || !membership) {
        return Response.json({ error: 'Workspace membership is required.' }, { status: 403, headers: corsHeaders });
      }
    }

    if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
      return Response.json({ error: 'Missing prompt.' }, { status: 400, headers: corsHeaders });
    }
    const trimmedPrompt = prompt.trim();
    if (trimmedPrompt.length > 1000) {
      return Response.json({ error: 'Prompt exceeds maximum length of 1000 characters.' }, { status: 400, headers: corsHeaders });
    }
    if (currentTab !== undefined && (typeof currentTab !== 'string' || !VALID_TABS.has(currentTab))) {
      return Response.json({ error: 'Invalid screen identifier.' }, { status: 400, headers: corsHeaders });
    }

    if (workspaceSummary !== undefined) {
      if (typeof workspaceSummary !== 'object' || workspaceSummary === null || Array.isArray(workspaceSummary)) {
        return Response.json({ error: 'Invalid workspace summary.' }, { status: 400, headers: corsHeaders });
      }
      const serialized = new TextEncoder().encode(JSON.stringify(workspaceSummary));
      if (serialized.byteLength > 16 * 1024) {
        return Response.json({ error: 'Workspace summary exceeds 16 KB limit.' }, { status: 400, headers: corsHeaders });
      }
    }

    const systemText = buildServerSystemInstruction(currentTab, workspaceSummary);
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemText }] },
        contents: [{ role: 'user', parts: [{ text: trimmedPrompt }] }],
        generationConfig: {
          temperature: 0.25,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      return Response.json({ error: `Gemini API error: ${errText.slice(0, 300)}` }, { status: 502, headers: corsHeaders });
    }

    const data = await res.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
    return Response.json({ ok: true, text: rawText, model: 'gemini-2.5-flash' }, { status: 200, headers: corsHeaders });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Assistant request failed.';
    return Response.json({ error: message }, { status: 500, headers: corsHeaders });
  }
});
