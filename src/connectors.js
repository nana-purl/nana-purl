// Everything Nana reaches outside the Sprite goes through here.
// On a Sprite, calls go to the connector gateway, which attaches the credential.
// The Sprite itself never sees a key.

const GATEWAY = process.env.NANA_GATEWAY_URL ?? 'http://sprite.internal/v1/gateway';
const MODEL = process.env.NANA_MODEL ?? 'anthropic/claude-sonnet-5.6';
const VOICE = process.env.NANA_VOICE ?? 'aura-2-athena-en';
const INDEX = process.env.NANA_PINECONE_INDEX ?? 'nana-purl';

export class ConnectorError extends Error {
  constructor(provider, status, detail) {
    super(`${provider} said ${status}${detail ? `: ${detail}` : ''}`);
    this.provider = provider; this.status = status;
  }
}

let cache = { at: 0, map: null };

// Ask the gateway which connectors this Sprite may use.
export async function discover({ fresh = false } = {}) {
  if (!fresh && cache.map && Date.now() - cache.at < 60e3) return cache.map;
  const map = {};
  try {
    const res = await fetch(`${GATEWAY}/list`, { signal: AbortSignal.timeout(4000) });
    if (res.ok) {
      const { connections = [] } = await res.json();
      for (const c of connections) {
        if (!c.provider || map[c.provider]) continue;
        const base = c.gateway_base_url ?? (c.id && `${GATEWAY}/${c.provider}/${c.id}`);
        if (base) map[c.provider] = { via: 'connector', base: base.replace(/\/+$/, ''), headers: {}, snippet: c.usage_snippet ?? '' };
      }
    }
  } catch { /* not on a Sprite */ }
  // Laptop development only.
  if (!map.openrouter && process.env.OPENROUTER_API_KEY)
    map.openrouter = { via: 'local key', base: 'https://openrouter.ai/api/v1', headers: { authorization: `Bearer ${process.env.OPENROUTER_API_KEY}` }, snippet: '' };
  if (!map.deepgram && process.env.DEEPGRAM_API_KEY)
    map.deepgram = { via: 'local key', base: 'https://api.deepgram.com', headers: { authorization: `Token ${process.env.DEEPGRAM_API_KEY}` }, snippet: '' };
  cache = { at: Date.now(), map };
  return map;
}

export async function careLabel() {
  const m = await discover();
  return {
    brain: m.openrouter?.via ?? null, voice: m.deepgram?.via ?? null, memory: m.pinecone?.via ?? null,
    model: MODEL,
  };
}

async function call(provider, path, { method = 'POST', json, body, headers = {}, timeout = 60e3 } = {}) {
  const c = (await discover())[provider];
  if (!c) throw new ConnectorError(provider, 'not connected');
  let res;
  try {
    res = await fetch(c.base + path, {
      method, signal: AbortSignal.timeout(timeout),
      headers: { ...c.headers, ...(json ? { 'content-type': 'application/json' } : {}), ...headers },
      body: json ? JSON.stringify(json) : body,
    });
  } catch (e) { throw new ConnectorError(provider, e.name === 'TimeoutError' ? 'timeout' : 'unreachable'); }
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200);
    throw new ConnectorError(provider, res.status, detail);
  }
  return res;
}

// --- Brain: OpenRouter ---

let chatPath = null;
export async function think(messages, tools) {
  const { openrouter } = await discover();
  // The connector's own usage snippet is the best evidence of the path it forwards.
  const hinted = openrouter?.snippet.match(/openrouter\/[^/\s"']+(\/[^\s"'\\]*chat\/completions)/)?.[1];
  const paths = chatPath ? [chatPath] : [...new Set([hinted, '/chat/completions', '/v1/chat/completions', '/api/v1/chat/completions'].filter(Boolean))];
  for (const [i, path] of paths.entries()) {
    try {
      const res = await call('openrouter', path, { json: { model: MODEL, messages, max_tokens: 2500, ...(tools ? { tools } : {}) }, timeout: 90e3 });
      const data = await res.json();
      const msg = data.choices?.[0]?.message;
      if (!msg) throw new ConnectorError('openrouter', 'no answer', data.error?.message);
      chatPath = path;
      return msg;
    } catch (e) {
      if (e.status === 404 && i < paths.length - 1) continue;
      throw e;
    }
  }
}

// --- Ears and voice: Deepgram ---

export async function listen(audio, type) {
  const res = await call('deepgram', '/v1/listen?model=nova-3&smart_format=true&detect_language=true', { body: audio, headers: { 'content-type': type } });
  const data = await res.json();
  return data.results?.channels?.[0]?.alternatives?.[0]?.transcript?.trim() ?? '';
}

export async function speak(text) {
  const res = await call('deepgram', `/v1/speak?model=${encodeURIComponent(VOICE)}&encoding=mp3`, { json: { text: text.slice(0, 1900) } });
  return Buffer.from(await res.arrayBuffer());
}

// --- Long memory: Pinecone Documents API ---

const PC = { 'x-pinecone-api-version': '2026-10' };
const docs = (ns, op) => `/indexes/${INDEX}/namespaces/${ns}/documents/${op}`;
let indexReady = false;

async function ensureIndex() {
  if (indexReady) return true;
  try {
    const res = await call('pinecone', `/indexes/${INDEX}`, { method: 'GET', headers: PC, timeout: 10e3 });
    return (indexReady = Boolean((await res.json()).status?.ready));
  } catch (e) {
    if (e.status !== 404) throw e;
    await call('pinecone', '/indexes', { headers: PC, json: { name: INDEX, schema: { fields: { memory: { type: 'string', full_text_search: { language: 'en' }, embed: {} } } } } });
    return false; // Being built. The caller tries again next time.
  }
}

// Push any patch Pinecone has not seen. Safe to call often; failures are retried next time.
export async function remember(sweater) {
  if (!(await discover()).pinecone) return;
  const fresh = sweater.patches.filter((p) => !p.indexed).slice(0, 50);
  if (!fresh.length || !(await ensureIndex())) return;
  await call('pinecone', docs(sweater.id, 'upsert'), {
    headers: PC, timeout: 15e3,
    json: { documents: fresh.map((p) => ({ _id: p.id, memory: `${p.title}. ${p.text}`, kind: p.kind })) },
  });
  for (const p of fresh) p.indexed = true;
}

export async function semanticSearch(sweaterId, query) {
  if (!(await discover()).pinecone || !(await ensureIndex())) return null;
  const res = await call('pinecone', docs(sweaterId, 'search'), {
    headers: PC, timeout: 10e3,
    json: { top_k: 6, score_by: [{ type: 'embed', fields: ['memory'], query }], include_fields: ['memory'] },
  });
  const data = await res.json();
  return (data.matches ?? data.result?.hits ?? []).map((m) => m._id ?? m.id);
}

export async function forget(sweaterId, ids) {
  if (!ids.length || !(await discover()).pinecone) return;
  await call('pinecone', docs(sweaterId, 'delete'), { headers: PC, json: { ids }, timeout: 10e3 });
}
