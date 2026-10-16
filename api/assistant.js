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

    // Fast-path models verified for this key first so responses return in <1s
    const candidateModels = [
      'gemini-flash-lite-latest',
      'gemini-flash-latest',
      'gemini-2.5-flash-lite',
      'gemini-2.5-flash',
      'gemini-2.0-flash',
    ];

    const errors = [];

    for (const model of candidateModels) {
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

    // Fallback: dynamically discover available generateContent models if default names change
    try {
      const listRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(geminiKey)}`
      );
      if (listRes.ok) {
        const listData = await listRes.json();
        const available = (listData.models || [])
          .filter(
            m =>
              Array.isArray(m.supportedGenerationMethods) &&
              m.supportedGenerationMethods.includes('generateContent') &&
              typeof m.name === 'string' &&
              m.name.includes('gemini') &&
              !m.name.includes('tts') &&
              !m.name.includes('image') &&
              !m.name.includes('vision') &&
              !m.name.includes('embedding')
          )
          .map(m => m.name.replace(/^models\//, ''))
          .filter(m => !candidateModels.includes(m));

        for (const model of available) {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
            geminiKey
          )}`;
          const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ text: combinedText }] }],
              generationConfig: { temperature: 0.25 },
            }),
          });
          if (response.ok) {
            const data = await response.json();
            const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
            if (text) {
              return res.status(200).json({ ok: true, text, model });
            }
          }
        }
      }
    } catch {
      // Ignore fallback discovery failure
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
