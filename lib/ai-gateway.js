const MODEL = process.env.AI_GATEWAY_MODEL || 'zai/glm-4.7-flash';

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(payload));
}
async function readJson(req, maxBytes = 12000) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch (_) { return null; } }
  return new Promise((resolve) => {
    const chunks = []; let size = 0; let tooLarge = false;
    req.on('data', (chunk) => { size += chunk.length; if (size > maxBytes) tooLarge = true; else if (!tooLarge) chunks.push(chunk); });
    req.on('end', () => { if (tooLarge) return resolve(null); try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (_) { resolve(null); } });
    req.on('error', () => resolve(null));
  });
}
function parseMessages(input) {
  if (!Array.isArray(input) || input.length < 1) return null;
  const messages = input.slice(-8).map((item) => {
    if (!item || !['user', 'assistant'].includes(item.role) || typeof item.content !== 'string') return null;
    const content = item.content.trim();
    return content && content.length <= 1500 ? { role: item.role, content } : null;
  });
  if (messages.some((item) => !item) || messages[messages.length - 1].role !== 'user') return null;
  return messages.reduce((sum, item) => sum + item.content.length, 0) <= 6500 ? messages : null;
}
function rateLimit(req, scope, limit = 10, windowMs = 60000) {
  const forwarded = (req.headers || {})['x-real-ip'] || (req.headers || {})['x-forwarded-for'] || 'unknown';
  const ip = String(forwarded).split(',')[0].trim().slice(0, 80) || 'unknown';
  const key = scope + ':' + ip, now = Date.now();
  const store = globalThis.__ashmilAdminAiLimits || (globalThis.__ashmilAdminAiLimits = new Map());
  let row = store.get(key);
  if (!row || now - row.start >= windowMs) row = { start: now, count: 0 };
  row.count += 1; store.set(key, row);
  if (store.size > 2000) for (const [k, v] of store) if (now - v.start > windowMs * 2) store.delete(k);
  return row.count <= limit;
}
async function askGateway(req, system, messages, maxTokens = 650) {
  const headers = req.headers || {};
  const token = headers['x-vercel-oidc-token'] || process.env.VERCEL_OIDC_TOKEN || process.env.AI_GATEWAY_API_KEY;
  if (!token) { const e = new Error('AI authentication is unavailable.'); e.status = 503; e.code = 'AI_AUTH_MISSING'; throw e; }
  const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 18000);
  try {
    const response = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: MODEL, messages: [{ role: 'system', content: system }, ...messages], temperature: 0.3, max_tokens: maxTokens }),
      signal: controller.signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = data && data.error && data.error.message;
      const e = new Error(typeof detail === 'string' ? detail.slice(0, 400) : 'AI Gateway request failed.');
      e.status = response.status;
      e.code = response.status === 402 || response.status === 403 ? 'AI_GATEWAY_BILLING' : 'AI_GATEWAY_FAILED';
      throw e;
    }
    const reply = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (typeof reply !== 'string' || !reply.trim()) { const e = new Error('The AI provider returned an empty response.'); e.status = 502; e.code = 'EMPTY_AI_REPLY'; throw e; }
    return { reply: reply.trim(), model: MODEL };
  } catch (e) {
    if (e && e.name === 'AbortError') { e.status = 504; e.code = 'AI_TIMEOUT'; e.message = 'The AI request timed out.'; }
    throw e;
  } finally { clearTimeout(timeout); }
}
function safeStatus(error) {
  const status = Number(error && error.status);
  if (status === 429) return 429;
  if (status === 504) return 504;
  if (status === 402 || status === 403) return 503;
  if (status >= 400 && status < 500) return 503;
  return 502;
}
module.exports = { MODEL, sendJson, readJson, parseMessages, rateLimit, askGateway, safeStatus };
