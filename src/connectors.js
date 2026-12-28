// Everything Nana reaches outside the Sprite goes through here.
// On a Sprite, calls go to the connector gateway, which attaches the credential.
// The Sprite itself never sees a key.

const GATEWAY = process.env.NANA_GATEWAY_URL ?? 'http://sprite.internal/v1/gateway';
// Free models only, unless someone deliberately says otherwise. Chosen by talking to them on 28 December 2026;
// OpenRouter moves down the list when one is overloaded, which with free models is often.
const FREE = ['particle-ai/particle-1:free', 'nvidia/nemotron-3.5-super-vl:free', 'nvidia/nemotron-3.5-lightning:free'];
const PAID_OK = process.env.NANA_ALLOW_PAID === '1';
const PUBLIC = process.env.NANA_PUBLIC === '1';
const isFree = (m) => m.endsWith(':free') || m === 'openrouter/free';
const asked = (process.env.NANA_MODEL ?? '').split(',').map((m) => m.trim()).filter(Boolean);
const allowed = asked.filter((m) => PAID_OK || isFree(m)).slice(0, 3);
const MODELS = allowed.length ? allowed : FREE;
if (allowed.length < asked.length) console.warn('[models] ignoring some of NANA_MODEL: at most three, and paid models need NANA_ALLOW_PAID=1');
const VOICE = process.env.NANA_VOICE ?? 'flux-steph-en';
// Fixed on purpose: automatic detection took accented English for Turkish. 'multi' hears a mix of languages.
const LANGUAGE = process.env.NANA_LANGUAGE ?? 'en';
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
        // OpenRouter usually arrives as a Custom API connector pointed at openrouter.ai.
        const provider = c.provider === 'custom_api' && /openrouter/i.test(JSON.stringify(c)) ? 'openrouter' : c.provider;
        if (!provider || map[provider]) continue;
        const base = c.gateway_base_url ?? (c.id && `${GATEWAY}/${c.provider}/${c.id}`);
        if (base) map[provider] = { via: 'connector', base: base.replace(/\/+$/, ''), headers: {}, snippet: c.usage_snippet ?? '' };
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
  const b = await brain();
  return {
    brain: m[b]?.via ?? null, brainName: b && BRAINS[b], voice: m.deepgram?.via ?? null, memory: m.pinecone?.via ?? null,
    model: b === 'openrouter' ? MODELS[0] : claudeModel(),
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

// --- Brain: OpenRouter, or Claude directly ---

const BRAINS = { openrouter: 'OpenRouter', claude: 'Claude', anthropic: 'Claude' };
const MAX_TOKENS = 16000; // Room to think and to draw. Only what is used is billed.

export async function brain() {
  const m = await discover();
  // Claude is always paid, so strangers only get it when that was chosen on purpose.
  return Object.keys(BRAINS).find((p) => m[p] && (p === 'openrouter' || PAID_OK || !PUBLIC)) ?? null;
}

// Speaks the chat-completions shape to the agent, whichever brain answers.
// `last` asks for a spoken answer with no more tool calls.
export async function think(messages, tools, { last = false } = {}) {
  const provider = await brain();
  if (!provider) throw new ConnectorError('brain', 'not connected');
  return provider === 'openrouter' ? viaOpenRouter(messages, tools, last) : viaClaude(provider, messages, tools, last);
}

let chatPath = null;
async function viaOpenRouter(messages, tools, last) {
  const { openrouter } = await discover();
  // The connector's own usage snippet is the best evidence of the path it forwards.
  const hinted = openrouter?.snippet.match(/openrouter\/[^/\s"']+(\/[^\s"'\\]*chat\/completions)/)?.[1];
  const paths = chatPath ? [chatPath] : [...new Set([hinted, '/chat/completions', '/v1/chat/completions', '/api/v1/chat/completions'].filter(Boolean))];
  const json = {
    models: MODELS, reasoning: { effort: 'low' },
    // A second lock: OpenRouter itself refuses any route that costs money.
    ...(PAID_OK ? {} : { provider: { max_price: { prompt: 0, completion: 0 } } }),
    messages: messages.map(({ blocks, ...m }) => m), max_tokens: MAX_TOKENS, ...(tools ? { tools, ...(last ? { tool_choice: 'none' } : {}) } : {}),
  };
  for (const [i, path] of paths.entries()) {
    try {
      const res = await call('openrouter', path, { json, timeout: 90e3 });
      const data = await res.json();
      const msg = data.choices?.[0]?.message;
      if (!msg) throw new ConnectorError('openrouter', 'no answer', data.error?.message);
      chatPath = path;
      return msg;
    } catch (e) {
      // A 404 from a model's own provider is not a wrong path.
      if (e.status === 404 && !/provider returned/i.test(e.message) && i < paths.length - 1) continue;
      throw e;
    }
  }
}

// OpenRouter writes anthropic/claude-sonnet-5.6 where Anthropic writes claude-sonnet-5-6.
const claudeModel = () => asked.find((m) => m.startsWith('anthropic/'))?.slice(10).replaceAll('.', '-') ?? 'claude-sonnet-5-6';

async function viaClaude(provider, messages, tools, last) {
  const turns = [];
  for (const m of messages) {
    if (m.role === 'system') continue;
    if (m.role === 'tool') {
      // Every result from one step belongs in a single user message.
      const block = { type: 'tool_result', tool_use_id: m.tool_call_id, content: m.content };
      const prev = turns.at(-1);
      if (prev?.results) prev.content.push(block); else turns.push({ role: 'user', content: [block], results: true });
    } else turns.push({ role: m.role, content: m.blocks ?? m.content }); // Thinking blocks must go back untouched.
  }
  const res = await call(provider, '/v1/messages', {
    headers: { 'anthropic-version': '2023-06-01' }, timeout: 90e3,
    json: {
      model: claudeModel(), max_tokens: MAX_TOKENS, output_config: { effort: 'medium' },
      system: messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n'),
      messages: turns.map(({ role, content }) => ({ role, content })),
      // The tool list stays the same all turn, because thinking is tied to what came before it.
      ...(tools ? { tools: tools.map(({ function: f }) => ({ name: f.name, description: f.description, input_schema: f.parameters })), ...(last ? { tool_choice: { type: 'none' } } : {}) } : {}),
    },
  });
  const data = await res.json();
  if (data.stop_reason === 'refusal') return { content: 'No, dear. I will not be knitting that one.' };
  const blocks = data.content ?? [];
  const content = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('').trim() || null;
  // A call is only complete when the model stopped in order to make it.
  const calls = data.stop_reason === 'tool_use' ? blocks.filter((b) => b.type === 'tool_use') : [];
  if (!content && !calls.length) throw new ConnectorError(provider, 'no answer', data.stop_reason);
  return { content, blocks, tool_calls: calls.map((b) => ({ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input) } })) };
}

// --- Ears and voice: Deepgram ---

export async function listen(audio, type) {
  const res = await call('deepgram', `/v1/listen?model=nova-3&smart_format=true&language=${encodeURIComponent(LANGUAGE)}`, { body: audio, headers: { 'content-type': type } });
  const data = await res.json();
  return { text: data.results?.channels?.[0]?.alternatives?.[0]?.transcript?.trim() ?? '', seconds: Number(data.metadata?.duration) || 0 };
}

export const SPOKEN = 700; // Characters read aloud at most.
// Flux sends nothing until a whole request is spoken, so a long reply means a long silence.
// Speaking the sentences side by side gets the first one out in a few seconds.
export function sentences(text, most = 4) {
  const out = [];
  for (const bit of text.slice(0, SPOKEN).match(/[^.!?]+(?:[.!?]+["')\]]*|$)\s*/g) ?? []) {
    if (out.length && (out.at(-1).length < 25 || out.length === most)) out[out.length - 1] += bit; else out.push(bit);
  }
  return out.map((x) => x.trim()).filter((x) => /[\p{L}\p{N}]/u.test(x));
}

export async function speak(text) {
  // Flux voices live on v2 and can be slowed down. Aura voices stay on v1.
  const how = VOICE.startsWith('flux-') ? '/v2/speak?speed=0.85&expressivity=1&' : '/v1/speak?';
  const parts = sentences(text).map((t) => call('deepgram', `${how}model=${encodeURIComponent(VOICE)}&encoding=mp3`, { json: { text: t } })
    .then(async (res) => Buffer.from(await res.arrayBuffer())));
  for (const p of parts) p.catch(() => {}); // Reported when its turn comes.
  await parts[0]; // Fail before any sound is sent, not after.
  return (async function* () { for (const p of parts) yield await p; })();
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
