import { createHash } from 'node:crypto';

const DEFAULT_ALLOWED_ORIGINS = new Set([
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

const CANDIDATE_MODELS = [
  'gemini-flash-lite-latest',
  'gemini-flash-latest',
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
];

const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 20;
const rateLimitStore = new Map();

function getAllowedOrigin(origin) {
  if (!origin) return null;
  if (DEFAULT_ALLOWED_ORIGINS.has(origin)) return origin;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return origin;
  if (process.env.VERCEL_URL && origin === `https://${process.env.VERCEL_URL}`) return origin;
  const extra = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  if (extra.includes(origin)) return origin;
  return null;
}

function checkRateLimit(userId) {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const key = createHash('sha256').update(String(userId)).digest('hex');
  const timestamps = (rateLimitStore.get(key) || []).filter(ts => ts > cutoff);
  if (timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    rateLimitStore.set(key, timestamps);
    return false;
  }
  timestamps.push(now);
  rateLimitStore.set(key, timestamps);
  if (rateLimitStore.size > 1000) {
    for (const [k, list] of rateLimitStore) {
      if (!list.some(ts => ts > cutoff)) rateLimitStore.delete(k);
    }
  }
  return true;
}

function buildServerSystemInstruction(currentTab, workspaceSummary) {
  const safeTab = VALID_TABS.has(currentTab) ? currentTab : 'overview';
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

export default async function handler(req, res) {
  const origin = typeof req.headers?.origin === 'string' ? req.headers.origin : '';
  const allowedOrigin = origin ? getAllowedOrigin(origin) : null;

  if (origin && !allowedOrigin) {
    return res.status(403).json({ error: 'Origin not allowed.' });
  }

  if (allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const supabaseKey = (process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim();
  const configuredWorkspaceId = (process.env.WORKSPACE_ID || process.env.VITE_WORKSPACE_ID || '').trim();

  if (!supabaseUrl || !supabaseKey) {
    return res.status(503).json({ error: 'Authentication service is not configured on the server.' });
  }

  const authHeader = typeof req.headers?.authorization === 'string' ? req.headers.authorization : '';
  const tokenMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  const accessToken = tokenMatch?.[1]?.trim();
  if (!accessToken) {
    return res.status(401).json({ error: 'Authentication required.' });
  }

  let user;
  try {
    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${accessToken}`,
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!userRes.ok) {
      return res.status(401).json({ error: 'Invalid or expired session.' });
    }
    user = await userRes.json();
    if (!user?.id) {
      return res.status(401).json({ error: 'Invalid or expired session.' });
    }
  } catch {
    return res.status(401).json({ error: 'Could not verify user session.' });
  }

  if (configuredWorkspaceId) {
    try {
      const memberRes = await fetch(
        `${supabaseUrl}/rest/v1/baze_workspace_members?workspace_id=eq.${encodeURIComponent(
          configuredWorkspaceId
        )}&user_id=eq.${encodeURIComponent(user.id)}&select=role`,
        {
          headers: {
            apikey: supabaseKey,
            Authorization: `Bearer ${accessToken}`,
          },
          signal: AbortSignal.timeout(5000),
        }
      );
      if (!memberRes.ok) {
        return res.status(403).json({ error: 'Workspace membership could not be verified.' });
      }
      const rows = await memberRes.json();
      if (!Array.isArray(rows) || rows.length === 0) {
        return res.status(403).json({ error: 'Workspace membership is required.' });
      }
    } catch {
      return res.status(403).json({ error: 'Workspace membership could not be verified.' });
    }
  }

  if (!checkRateLimit(user.id)) {
    return res.status(429).json({ error: 'Rate limit exceeded. Please wait a few minutes before asking again.' });
  }

  const rawKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
  const geminiKey = rawKey.trim().replace(/^["']|["']$/g, '');
  if (!geminiKey) {
    return res.status(501).json({
      error: 'Server GEMINI_API_KEY environment variable is not configured.',
    });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const { prompt, currentTab, workspaceSummary } = body;

    if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
      return res.status(400).json({ error: 'Missing prompt.' });
    }
    const trimmedPrompt = prompt.trim();
    if (trimmedPrompt.length > 1000) {
      return res.status(400).json({ error: 'Prompt exceeds maximum length of 1000 characters.' });
    }
    if (currentTab !== undefined && (typeof currentTab !== 'string' || !VALID_TABS.has(currentTab))) {
      return res.status(400).json({ error: 'Invalid screen identifier.' });
    }

    if (workspaceSummary !== undefined) {
      if (typeof workspaceSummary !== 'object' || workspaceSummary === null || Array.isArray(workspaceSummary)) {
        return res.status(400).json({ error: 'Invalid workspace summary.' });
      }
      const serializedSummary = JSON.stringify(workspaceSummary);
      if (Buffer.byteLength(serializedSummary, 'utf8') > 16 * 1024) {
        return res.status(400).json({ error: 'Workspace summary exceeds 16 KB limit.' });
      }
    }

    const systemText = buildServerSystemInstruction(currentTab, workspaceSummary);
    const errors = [];

    for (const model of CANDIDATE_MODELS) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
        geminiKey
      )}`;
      const response = await fetch(url, {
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

      if (response.ok) {
        const data = await response.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) {
          return res.status(200).json({ ok: true, text, model });
        }
      } else {
        const errText = await response.text();
        errors.push({ model, status: response.status, error: errText.slice(0, 200) });
      }
    }

    return res.status(502).json({
      error: 'Gemini upstream request failed.',
      attempts: errors.slice(0, 4),
    });
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Server assistant error.',
    });
  }
}
