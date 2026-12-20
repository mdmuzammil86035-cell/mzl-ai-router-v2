
const express = require('express');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors({ origin: '*', methods: ['GET', 'POST', 'OPTIONS'], allowedHeaders: ['Content-Type', 'Authorization'] }));
app.use(express.json({ limit: '10mb' }));

app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok', service: 'MZL.AI All-Rounder Router' });
});

async function fetchWithTimeout(url, options, timeoutMs = 6500) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function tryGemini(prompt, system, modelName) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(key)}`;
  const res = await fetchWithTimeout(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { maxOutputTokens: 200, temperature: 0.7 }
    })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || `Gemini ${modelName} HTTP ${res.status}`);
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Empty Gemini response');
  return { reply: text, route: `gemini:${modelName}` };
}

async function tryOpenAI(prompt, system) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  const res = await fetchWithTimeout('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      max_tokens: 200,
      messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }]
    })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || `OpenAI HTTP ${res.status}`);
  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new Error('Empty OpenAI response');
  return { reply: text, route: 'openai:gpt-4o-mini' };
}

async function tryOpenRouter(prompt, system) {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) return null;
  const res = await fetchWithTimeout('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: 'meta-llama/llama-3.3-70b-instruct',
      max_tokens: 200,
      messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }]
    })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || `OpenRouter HTTP ${res.status}`);
  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new Error('Empty OpenRouter response');
  return { reply: text, route: 'openrouter:llama' };
}

app.post('/api/chat', async (req, res) => {
  const prompt = String(req.body?.prompt || '').trim();
  if (!prompt) return res.status(400).json({ error: 'Prompt is required' });
  const lang = String(req.body?.lang || 'hi');
  const voiceGender = String(req.body?.voiceGender || 'male');
  const system = String(req.body?.system || `Reply concisely in ${lang}. Voice: ${voiceGender}.`);

  const routes = [
    () => tryGemini(prompt, system, 'gemini-3.8-flash'),
    () => tryGemini(prompt, system, 'gemini-3.5-flash-lite'),
    () => tryGemini(prompt, system, 'gemini-2.5-flash'),
    () => tryOpenAI(prompt, system),
    () => tryOpenRouter(prompt, system)
  ];

  for (const fn of routes) {
    try {
      const out = await fn();
      if (out && out.reply) return res.status(200).json(out);
    } catch (_) {
      // Silent shift to next route so end user never sees busy/error banners
    }
  }

  const fallbackReply = lang === 'hi'
    ? 'मैं तैयार हूँ! अभी सर्वर पर की सेटअप पूरा होते ही पूरा जवाब मिलेगा।'
    : 'Ready! Please configure server API keys to enable live responses.';
  return res.status(200).json({ reply: fallbackReply, route: 'fallback:safe' });
});

app.listen(PORT, () => {
  console.log(`MZL.AI All-Rounder Server running on port ${PORT}`);
});

