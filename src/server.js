import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store, SWEATER_ID, newId } from './store.js';
import * as net from './connectors.js';
import * as nana from './agent.js';
import { wearSample } from './sample.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DATA = process.env.NANA_DATA ?? join(ROOT, 'data');
const PORT = Number(process.env.PORT ?? 8080);
// Private (default): one sweater, guarded by the Sprite's own sign-in.
// Public: every visitor gets their own sweater, with daily limits.
const PUBLIC = process.env.NANA_PUBLIC === '1';
const PER_SWEATER = Number(process.env.NANA_DAILY_PER_SWEATER ?? 40);
const PER_DAY = Number(process.env.NANA_DAILY_TOTAL ?? 600);

const store = new Store(join(DATA, 'sweaters'));
const tickToken = randomBytes(24).toString('hex');
const voices = new Map();

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const FILES = new Set(['/index.html', '/app.js', '/loom.js', '/yarn.js', '/style.css', '/favicon.svg']);
const HEADERS = {
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }

let meter = { day: '', total: 0, each: new Map() };
function spend(id) {
  if (!PUBLIC) return;
  const day = new Date().toISOString().slice(0, 10);
  if (meter.day !== day) meter = { day, total: 0, each: new Map() };
  const mine = meter.each.get(id) ?? 0;
  if (mine >= PER_SWEATER) throw new HttpError(429, "Nana's hooves are sore. You have used today's chats; come back tomorrow.");
  if (meter.total >= PER_DAY) throw new HttpError(429, 'Nana has run out of wool for today. Come back tomorrow.');
  meter.total++; meter.each.set(id, mine + 1);
}

async function readBody(req, max) {
  const chunks = []; let size = 0;
  for await (const c of req) {
    if ((size += c.length) > max) throw new HttpError(413, 'That is too much wool at once.');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
async function readJson(req) {
  try { return JSON.parse((await readBody(req, 16e3)).toString() || '{}') ?? {}; }
  catch (e) { throw e instanceof HttpError ? e : new HttpError(400, 'Bad JSON.'); }
}

function whose(req, res) {
  if (!PUBLIC) return 'mine';
  const id = /(?:^|;\s*)sweater=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
  if (id && id.length === 32 && SWEATER_ID.test(id)) return id;
  const fresh = newId();
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  res.setHeader('set-cookie', `sweater=${fresh}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure}`);
  return fresh;
}

const view = async (s) => ({
  patches: s.patches.map(({ indexed, nagged, ...p }) => p), messages: s.messages.slice(-60),
  sample: s.sample, public: PUBLIC, care: await net.careLabel(), now: Date.now(),
});

function setZone(s, tz) {
  if (typeof tz !== 'string') return;
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); s.tz = tz; } catch { /* keep the old one */ }
}

async function api(req, res, path) {
  const send = (status, body) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };

  if (path === '/api/tick' && req.method === 'POST') {
    const given = Buffer.from(String(req.headers['x-tick-token'] ?? ''));
    if (given.length !== tickToken.length || !timingSafeEqual(given, Buffer.from(tickToken))) throw new HttpError(403, 'No.');
    return send(200, await tick());
  }

  // A custom header cannot be sent cross-site without a preflight, which we never grant.
  if (req.method !== 'GET' && req.headers['x-nana'] !== '1') throw new HttpError(403, 'Missing header.');
  const id = whose(req, res);

  if (path === '/api/sweater' && req.method === 'GET') {
    const s = await store.read(id);
    if (!s.patches.length && !s.messages.length) return send(200, await view(s));
    return send(200, await store.update(id, async (w) => { w.lastSeen = new Date().toISOString(); nana.noticeMoths(w); return view(w); }));
  }
  if (path === '/api/talk' && req.method === 'POST') {
    const { text, tz } = await readJson(req);
    if (typeof text !== 'string' || !text.trim()) throw new HttpError(400, 'Say something, dear.');
    if (text.length > 2000) throw new HttpError(413, 'Shorter, dear. Two thousand characters at most.');
    spend(id);
    return send(200, await store.update(id, async (s) => {
      setZone(s, tz); s.lastSeen = new Date().toISOString();
      await nana.talk(s, text.trim());
      return view(s);
    }));
  }
  if (path === '/api/listen' && req.method === 'POST') {
    const type = String(req.headers['content-type'] ?? '');
    if (!/^audio\/[\w.+-]+/.test(type)) throw new HttpError(415, 'That is not audio.');
    const audio = await readBody(req, 6e6);
    spend(id);
    return send(200, { text: await net.listen(audio, type) });
  }
  if (path === '/api/sample' && req.method === 'POST') {
    return send(200, await store.update(id, async (s) => {
      if (s.patches.length) throw new HttpError(409, 'There is already a sweater here.');
      setZone(s, (await readJson(req)).tz);
      wearSample(s); return view(s);
    }));
  }
  if (path === '/api/sweater' && req.method === 'DELETE') {
    await store.update(id, async (s) => {
      await net.forget(id, s.patches.filter((p) => p.indexed).map((p) => p.id)).catch((e) => console.warn('[forget]', e.message));
      s.patches = []; s.messages = []; s.sample = false;
    });
    await store.remove(id);
    return send(200, await view(await store.read(id)));
  }
  const speech = /^\/api\/speak\/([a-z0-9]{12})$/.exec(path);
  if (speech && req.method === 'GET') {
    const key = `${id}/${speech[1]}`;
    if (!voices.has(key)) {
      const m = (await store.read(id)).messages.find((x) => x.id === speech[1] && x.role === 'nana');
      if (!m) throw new HttpError(404, 'She never said that.');
      spend(id);
      const audio = await net.speak(m.text);
      voices.set(key, audio);
      if (voices.size > 60) voices.delete(voices.keys().next().value);
    }
    res.writeHead(200, { 'content-type': 'audio/mpeg', 'cache-control': 'private, max-age=3600' });
    return res.end(voices.get(key));
  }
  const one = /^\/api\/patches\/([a-z0-9]{10})(\/done)?$/.exec(path);
  if (one && (one[2] ? req.method === 'POST' : req.method === 'DELETE')) {
    return send(200, await store.update(id, async (s) => {
      const p = s.patches.find((x) => x.id === one[1]);
      if (!p) throw new HttpError(404, 'That patch is gone.');
      if (one[2]) nana.finish(p); else await nana.unravel(s, p);
      return view(s);
    }));
  }
  throw new HttpError(404, 'Nothing here.');
}

// Called hourly by a Sprites automation, which wakes the Sprite if it is asleep.
async function tick() {
  const done = { sweaters: 0, moths: 0, letters: 0, errors: 0 };
  const brain = Boolean((await net.discover()).openrouter);
  for (const id of await store.ids()) {
    done.sweaters++;
    try {
      await store.update(id, async (s) => {
        done.moths += nana.noticeMoths(s);
        if (brain && nana.wantsLetter(s)) { spend(id); if (await nana.morningLetter(s)) done.letters++; }
      });
    } catch (e) { done.errors++; console.warn('[tick]', id.slice(0, 6), e.message); }
  }
  return done;
}

const server = createServer(async (req, res) => {
  for (const [k, v] of Object.entries(HEADERS)) res.setHeader(k, v);
  try {
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/healthz') return res.end('baa');
    if (path.startsWith('/api/')) return await api(req, res, path);
    const file = path === '/' ? '/index.html' : path;
    if (req.method !== 'GET' || !FILES.has(file)) throw new HttpError(404, 'Nothing here.');
    const body = await readFile(join(ROOT, 'public', file));
    res.writeHead(200, { 'content-type': TYPES[extname(file)], 'cache-control': 'no-cache' });
    res.end(body);
  } catch (e) {
    const status = e.status >= 400 && e.status < 500 && e instanceof HttpError ? e.status : e instanceof net.ConnectorError ? 502 : 500;
    if (status >= 500) console.error('[error]', e instanceof net.ConnectorError ? e.message : e);
    const error = status === 500 ? 'Nana dropped a stitch. Try again.'
      : status === 502 ? `Nana dropped a stitch: her ${e.provider} connector ${e.status === 'timeout' ? 'took too long' : `failed (${e.status})`}. Try again.` : e.message;
    if (res.headersSent) return res.destroy();
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error }));
  }
});

await mkdir(DATA, { recursive: true });
await writeFile(join(DATA, '.tick-token'), tickToken, { mode: 0o600 });
server.listen(PORT, '0.0.0.0', () => console.log(`Nana Purl is knitting on http://localhost:${server.address().port} (${PUBLIC ? 'public' : 'private'})`));
