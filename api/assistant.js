export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed.' });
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
    const { prompt, systemInstruction } = body;

    if (!prompt || typeof prompt !== 'string') {
      return res.status(400).json({ error: 'Missing prompt.' });
    }

    const combinedText = systemInstruction
      ? `${String(systemInstruction)}\n\nUSER QUESTION:\n${prompt}`
      : prompt;

    const models = [
      'gemini-2.5-flash',
      'gemini-2.0-flash',
      'gemini-flash-latest',
      'gemini-1.5-flash',
    ];

    let lastStatus = 502;
    let lastError = '';

    for (const model of models) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
        geminiKey
      )}`;
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: combinedText }] }],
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
        lastStatus = response.status;
        lastError = await response.text();
      }
    }

    return res.status(502).json({
      error: 'Gemini upstream request failed.',
      upstreamStatus: lastStatus,
      details: lastError.slice(0, 500),
    });
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Server assistant error.',
    });
  }
}
