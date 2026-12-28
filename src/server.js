import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Meter, LimitError, visitor } from './limits.js';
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

const store = new Store(join(DATA, 'sweaters'));
const tickToken = randomBytes(24).toString('hex');
const voices = new Map();
const SOUND = { 'content-type': 'audio/mpeg', 'cache-control': 'private, no-cache' };

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const FILES = new Set(['/index.html', '/app.js', '/loom.js', '/yarn.js', '/quaver.js', '/style.css', '/favicon.svg']);
const HEADERS = {
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }

const count = (name, fallback) => { const n = Number(process.env[name] || fallback); if (!(n >= 0)) throw new Error(`${name} must be a number`); return n; };
// OpenRouter allows 50 free calls a day, or 1000 once the account has bought $10 of credit, and 20 a minute.
const BRAIN_DAILY = count('NANA_BRAIN_DAILY', 45);
// One voice unit is about 15 seconds heard or 200 characters spoken.
const VOICE_DAILY = count('NANA_VOICE_DAILY', 150);
const MAX_SWEATERS = count('NANA_MAX_SWEATERS', 2000);
const share = (day, least, most) => (PUBLIC ? Math.min(most, Math.max(least, Math.floor(day / 4))) : undefined);

await mkdir(DATA, { recursive: true });
const meter = new Meter(join(DATA, 'meter.json'), {
  brain: { day: BRAIN_DAILY, each: share(BRAIN_DAILY, 12, 60), minute: 15, eachMinute: PUBLIC ? 8 : undefined },
  voice: { day: VOICE_DAILY, each: share(VOICE_DAILY, 10, 40), minute: 20, eachMinute: PUBLIC ? 8 : undefined },
  sweater: { day: 300, each: PUBLIC ? 10 : undefined },
});
const SORRY = {
  voice: { you: 'You have used up her voice for today. You can still type.', everyone: 'Her voice is gone for today. You can still type.' },
  sweater: { you: 'That is enough new sweaters for one day.', everyone: 'Nana has run out of wool for new sweaters today. Come back tomorrow.' },
};
const sorry = (e) => SORRY[e.kind]?.[e.scope] ?? 'Slow down, dear. Give an old sheep a minute.';

// Nobody can fill the disk by throwing away cookies.
async function claim(id, who) {
  if (!PUBLIC || await store.has(id)) return;
  if ((await store.ids()).length >= MAX_SWEATERS) throw new HttpError(503, 'Nana has no wool left for new sweaters.');
  meter.take('sweater', who);
}

async function readBody(req, max) {
  // Refuse before reading, so the browser sees the message and not a dropped connection.
  if (Number(req.headers['content-length']) > max) throw new HttpError(413, 'That is too much wool at once.');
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
  const who = PUBLIC ? visitor(req) : 'me';
  if (PUBLIC) meter.knock(who, 120);
  const id = whose(req, res);
  const slowly = (fn) => meter.busy(who, { each: 3, all: 12 }, fn);

  if (path === '/api/sweater' && req.method === 'GET') {
    const s = await store.read(id);
    if (!s.patches.length && !s.messages.length) return send(200, await view(s));
    return send(200, await store.update(id, async (w) => { w.lastSeen = new Date().toISOString(); nana.noticeMoths(w); return view(w); }));
  }
  if (path === '/api/talk' && req.method === 'POST') {
    const { text, tz } = await readJson(req);
    if (typeof text !== 'string' || !text.trim()) throw new HttpError(400, 'Say something, dear.');
    if (text.length > 2000) throw new HttpError(413, 'Shorter, dear. Two thousand characters at most.');
    await claim(id, who);
    return send(200, await slowly(() => store.update(id, async (s) => {
      setZone(s, tz); s.lastSeen = new Date().toISOString();
      await nana.talk(s, text.trim(), () => meter.take('brain', who));
      return view(s);
    })));
  }
  if (path === '/api/listen' && req.method === 'POST') {
    const type = String(req.headers['content-type'] ?? '');
    if (!/^audio\/[\w.+-]+/.test(type)) throw new HttpError(415, 'That is not audio.');
    const audio = await readBody(req, 1.2e6); // The page records one minute at most.
    meter.take('voice', who);
    const { text, seconds } = await slowly(() => net.listen(audio, type));
    const more = Math.ceil(seconds / 15) - 1;
    if (more > 0) meter.add('voice', who, more);
    return send(200, { text });
  }
  if (path === '/api/sample' && req.method === 'POST') {
    await claim(id, who);
    return send(200, await store.update(id, async (s) => {
      if (s.patches.length) throw new HttpError(409, 'There is already a sweater here.');
      setZone(s, (await readJson(req)).tz);
      wearSample(s); return view(s);
    }));
  }
  if (path === '/api/sweater' && req.method === 'DELETE') {
    if (!(await store.has(id))) return send(200, await view(await store.read(id)));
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
      meter.take('voice', who, { n: Math.ceil(Math.min(m.text.length, net.SPOKEN) / 200) });
      const piece = /^bytes=(?!0-$)/.test(req.headers.range ?? ''); // Safari wants pieces, which need the whole file first.
      await slowly(async () => {
        const chunks = [], body = await net.speak(m.text);
        if (!piece) res.writeHead(200, SOUND);
        for await (const c of body) { chunks.push(c); if (!piece && !res.destroyed) res.write(c); }
        // Kept only when complete, so a dropped call is never replayed half-finished.
        voices.set(key, Buffer.concat(chunks));
        if (voices.size > 60) voices.delete(voices.keys().next().value);
      });
      if (!piece) return res.end();
    }
    const all = voices.get(key), r = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    if (!r) { res.writeHead(200, { ...SOUND, 'accept-ranges': 'bytes', 'content-length': all.length }); return res.end(all); }
    const from = Number(r[1]), to = Math.min(r[2] ? Number(r[2]) : Infinity, all.length - 1);
    if (from > to) { res.writeHead(416, { 'content-range': `bytes */${all.length}` }); return res.end(); }
    res.writeHead(206, { ...SOUND, 'accept-ranges': 'bytes', 'content-length': to - from + 1, 'content-range': `bytes ${from}-${to}/${all.length}` });
    return res.end(all.subarray(from, to + 1));
  }
  const one = /^\/api\/patches\/([a-z0-9]{10})(\/done)?$/.exec(path);
  if (one && (one[2] ? req.method === 'POST' : req.method === 'DELETE')) {
    if (!(await store.has(id))) throw new HttpError(404, 'That patch is gone.');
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
  const brain = Boolean(await net.brain());
  for (const id of await store.ids()) {
    done.sweaters++;
    try {
      await store.update(id, async (s) => {
        done.moths += nana.noticeMoths(s);
        if (brain && nana.wantsLetter(s)) {
          // Letters may only use a little of the day, however many visitors there were.
          try { meter.take('brain', 'letters', { each: 5 }); } catch (e) { if (e instanceof LimitError) return; throw e; }
          if (await nana.morningLetter(s)) done.letters++;
        }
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
    const status = e instanceof LimitError ? 429 : e.status >= 400 && e.status < 500 && e instanceof HttpError ? e.status : e instanceof net.ConnectorError ? 502 : 500;
    if (status >= 500) console.error('[error]', e instanceof net.ConnectorError ? e.message : e);
    const error = status === 500 ? 'Nana dropped a stitch. Try again.'
      : status === 502 ? `Nana dropped a stitch: her ${e.provider} connector ${e.status === 'timeout' ? 'took too long' : `failed (${e.status})`}. Try again.` : e instanceof LimitError ? sorry(e) : e.message;
    if (res.headersSent) return res.destroy();
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error }));
  }
});

// Do not let slow or idle connections pile up.
server.headersTimeout = 10e3; server.requestTimeout = 30e3; server.maxConnections = 300;
await writeFile(join(DATA, '.tick-token'), tickToken, { mode: 0o600 });
server.listen(PORT, '0.0.0.0', () => console.log(`Nana Purl is knitting on http://localhost:${server.address().port} (${PUBLIC ? 'public' : 'private'})`));
