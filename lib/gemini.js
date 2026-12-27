// Thin client for the Gemini generateContent endpoint with JSON-schema output.
const API_ROOT = 'https://generativelanguage.googleapis.com/v1beta/models';
export const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

export class GeminiError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

function apiKey() {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new GeminiError('GEMINI_API_KEY is not set on the server', 500, null);
  return key;
}

async function postOnce({ system, user, schema, temperature, maxOutputTokens, timeoutMs, model }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const body = {
    contents: [{ role: 'user', parts: [{ text: user }] }],
    generationConfig: {
      temperature: temperature ?? 0.1,
      maxOutputTokens: maxOutputTokens ?? 2048,
      responseMimeType: 'application/json',
    },
  };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  if (schema) body.generationConfig.responseSchema = schema;
  try {
    const res = await fetch(`${API_ROOT}/${model || MODEL}:generateContent?key=${apiKey()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await res.text();
    if (!res.ok) throw new GeminiError(`model call failed (${res.status})`, res.status, text.slice(0, 400));
    return text;
  } finally {
    clearTimeout(timer);
  }
}

function parseJson(text) {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new Error('model did not return JSON');
  }
}

/** Calls the model and returns the parsed JSON payload. Retries once on rate limits and 5xx. */
export async function generateJson(opts) {
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const raw = await postOnce({ timeoutMs: 25000, ...opts });
      const data = JSON.parse(raw);
      const candidate = data?.candidates?.[0];
      const parts = candidate?.content?.parts || [];
      const text = parts.map((p) => p.text || '').join('');
      if (!text) throw new Error(`empty model response (${candidate?.finishReason || 'no reason'})`);
      return parseJson(text);
    } catch (err) {
      lastErr = err;
      const status = err.status || 0;
      const retryable = status === 429 || status === 503 || status === 500 || err.name === 'AbortError';
      if (!retryable || attempt === 2) break;
      await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
    }
  }
  throw lastErr;
}
