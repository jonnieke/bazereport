const allowedOrigins = new Set([
  'https://bazereport.app',
  'https://www.bazereport.app',
]);

function isOriginAllowed(origin: string): boolean {
  if (!origin) return true;
  if (allowedOrigins.has(origin)) return true;
  if (/^https:\/\/[a-z0-9-.]+\.vercel\.app$/i.test(origin)) return true;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;
  return false;
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get('origin') ?? '';
  if (!isOriginAllowed(origin)) return new Response('Origin not allowed', { status: 403 });
  const corsHeaders = {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed.' }, { status: 405, headers: corsHeaders });
  }

  try {
    const geminiKey = Deno.env.get('GEMINI_API_KEY') ?? Deno.env.get('GOOGLE_API_KEY');
    if (!geminiKey) {
      return Response.json(
        { error: 'GEMINI_API_KEY is not configured in Supabase Edge Function secrets.' },
        { status: 501, headers: corsHeaders }
      );
    }

    const { prompt, systemInstruction } = await request.json();
    if (!prompt || typeof prompt !== 'string') {
      return Response.json({ error: 'Missing prompt.' }, { status: 400, headers: corsHeaders });
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: systemInstruction
          ? { parts: [{ text: String(systemInstruction) }] }
          : undefined,
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.25,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      return Response.json({ error: `Gemini API error: ${errText}` }, { status: 502, headers: corsHeaders });
    }

    const data = await res.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
    return Response.json({ ok: true, text: rawText, model: 'gemini-2.5-flash' }, { status: 200, headers: corsHeaders });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Assistant request failed.';
    return Response.json({ error: message }, { status: 500, headers: corsHeaders });
  }
});
