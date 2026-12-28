import { weave, paint, paintPatch, slot, COLS, MID, ASPECT, PATCH_W, PATCH_H, HALF } from './loom.js';
import { holeCount } from './yarn.js';
import { quaver, RATE } from './quaver.js';

const $ = (id) => document.getElementById(id);
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let state = null, cloth = null, busy = false, voiceOn = localStorage.voice === 'on', lightsOn = localStorage.lights !== 'off';

async function api(method, path, body, headers = {}) {
  const blob = body instanceof Blob;
  let res;
  try {
    res = await fetch('/api' + path, { method, headers: { 'x-nana': '1', ...(body && !blob ? { 'content-type': 'application/json' } : {}), ...headers }, body: body && !blob ? JSON.stringify(body) : body });
  } catch { throw new Error("Can't reach Nana. Check your connection and try again."); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Nana dropped a stitch (${res.status}). Try again.`);
  return data;
}
function oops(e) { $('oops').hidden = !e; $('oops').textContent = e ? e.message : ''; }

// ---------- Sweater ----------
const base = $('cloth'), fuss = $('fuss');
let W = 8, knitting = null;

function fitCloth() {
  if (!state) return;
  cloth = weave(state.patches);
  const dpr = Math.min(2, devicePixelRatio || 1);
  W = Math.max(3, ($('sweater').clientWidth * dpr) / COLS);
  for (const c of [base, fuss]) { c.width = Math.round(COLS * W); c.height = Math.round(cloth.rows * W * ASPECT); }
  $('nose').style.left = `${((MID + 0.5) / COLS) * 100}%`; $('nose').style.top = `${(30 / cloth.rows) * 100}%`;
  draw();
}
function draw() {
  let hide;
  if (knitting) {
    const { slots, done } = knitting;
    hide = (x, y) => slots.some((s, i) => {
      const px = x - s.x, py = y - s.y;
      return px >= 0 && py >= 0 && px < PATCH_W && py < PATCH_H && i * PATCH_W * PATCH_H + py * PATCH_W + (py % 2 ? PATCH_W - 1 - px : px) >= done;
    });
  }
  paint(base.getContext('2d'), cloth, W, hide);
}

function knitIn(ids) {
  const slots = ids.map((id) => state.patches.findIndex((p) => p.id === id)).filter((i) => i >= 0).map(slot);
  if (!slots.length || calm.matches) return;
  const total = slots.length * PATCH_W * PATCH_H, start = performance.now(), ms = Math.min(6000, 2600 * slots.length);
  knitting = { slots, done: 0 }; const mine = knitting; let clicked = 0;
  const step = (t) => {
    if (knitting !== mine) return;
    mine.done = Math.floor(Math.max(0, (t - start) / ms) * total);
    if (mine.done - clicked > 14) { clicked = mine.done; tick(); }
    if (mine.done >= total) knitting = null; else requestAnimationFrame(step);
    draw();
  };
  requestAnimationFrame(step);
}

// Lights, googly eyes, needles and moths live on the layer above.
const BULBS = ['#ff3b4f', '#ffe14a', '#4dff88', '#5ab4ff', '#ff7ae0'];
const look = { x: 0, y: 0 };
addEventListener('pointermove', (e) => {
  const r = base.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height * 0.24), d = Math.hypot(dx, dy) || 1;
  look.x = dx / d; look.y = dy / d;
}, { passive: true });

function decorate(ms, still = false) {
  if (!cloth) return;
  const g = fuss.getContext('2d'), h = W * ASPECT, t = still ? 0 : ms / 1000;
  g.clearRect(0, 0, fuss.width, fuss.height);
  const dot = (x, y, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };

  // Fairy lights: two swags over the yoke, one along the hem
  let n = 0;
  const swag = (x0, x1, y0, sag, count) => {
    const at = (k) => [((x0 + (x1 - x0) * k) + MID + 0.5) * W, (y0 + Math.sin(k * Math.PI) * sag) * h];
    g.strokeStyle = '#0d3b22'; g.lineWidth = W * 0.45; g.beginPath();
    for (let i = 0; i <= 40; i++) g.lineTo(...at(i / 40)); g.stroke();
    for (let i = 0; i < count; i++, n++) {
      const [x, y] = at((i + 0.5) / count), c = BULBS[n % 5], on = lightsOn && Math.floor(t * 1.6 + n * 0.62) % 3 !== 0;
      if (on) { const glow = g.createRadialGradient(x, y + W, 0, x, y + W, W * 4.4); glow.addColorStop(0, c + 'b0'); glow.addColorStop(1, c + '00'); g.fillStyle = glow; g.fillRect(x - W * 5, y - W * 4, W * 10, W * 10); }
      g.fillStyle = '#0d3b22'; g.fillRect(x - W * 0.45, y - W * 0.3, W * 0.9, W * 0.8);
      g.fillStyle = c; g.globalAlpha = on ? 1 : 0.55; g.beginPath(); g.ellipse(x, y + W * 1.35, W * 0.75, W * 1.15, 0, 0, 7); g.fill(); g.globalAlpha = 1;
      dot(x - W * 0.25, y + W, W * 0.2, '#fff');
    }
  };
  swag(-HALF + 1, -11, 15, 5, 6); swag(11, HALF - 1, 15, 5, 6); swag(-HALF, HALF, cloth.rows - 7, 2.5, 15);

  // Reindeer: eyes follow you, nose glows
  for (const s of [-1, 1]) {
    const x = (MID + 0.5 + s * 3) * W, y = 24.5 * h;
    dot(x, y, W * 2.1, '#2a2033'); dot(x, y, W * 1.8, '#fff'); dot(x + look.x * W * 0.8, y + look.y * W * 0.8, W * 0.95, '#15101a');
  }
  const nx = (MID + 0.5) * W, ny = 30 * h, pulse = honking > ms ? 1.35 : 1 + Math.sin(t * 2.4) * 0.05;
  if (lightsOn) { const gl = g.createRadialGradient(nx, ny, 0, nx, ny, W * 7); gl.addColorStop(0, '#ff3048aa'); gl.addColorStop(1, '#ff304800'); g.fillStyle = gl; g.fillRect(nx - W * 7, ny - W * 7, W * 14, W * 14); }
  dot(nx, ny, W * 2.6 * pulse, '#e01631'); dot(nx - W * 0.8, ny - W * 0.9, W * 0.65, '#ffd0d6');

  if (knitting && !still) {
    const i = Math.min(knitting.done, knitting.slots.length * PATCH_W * PATCH_H - 1), s = knitting.slots[Math.floor(i / (PATCH_W * PATCH_H))], k = i % (PATCH_W * PATCH_H);
    const row = Math.floor(k / PATCH_W), col = row % 2 ? PATCH_W - 1 - (k % PATCH_W) : k % PATCH_W, x = (s.x + col + 0.5) * W, y = (s.y + row + 0.5) * h, jab = Math.sin(t * 38) * 0.12;
    for (const d of [-1, 1]) {
      g.save(); g.translate(x, y); g.rotate(d * (0.7 + jab)); g.lineCap = 'round';
      g.strokeStyle = '#2a2033'; g.lineWidth = W * 1.5; g.beginPath(); g.moveTo(0, W); g.lineTo(0, -W * 17); g.stroke();
      g.strokeStyle = '#c9d4e0'; g.lineWidth = W * 0.9; g.stroke(); dot(0, -W * 17, W * 1.4, '#ff6fae'); g.restore();
    }
  }

  const late = state.patches.map((p, i) => [p, i]).filter(([p]) => !p.doneAt && holeCount(p) > 0).slice(-8);
  for (const [p, i] of late) {
    const s = slot(i), many = holeCount(p) > 4 ? 2 : 1;
    for (let m = 0; m < many; m++) {
      const q = i * 2.3 + m * 3.1, x = (s.x + 7.5 + Math.sin(t * 0.9 + q) * 8 + Math.sin(t * 2.3 + q) * 2) * W, y = (s.y + 6.5 + Math.cos(t * 1.2 + q * 1.7) * 7) * h, flap = still ? 0.8 : 0.35 + Math.abs(Math.sin(t * 17 + q)) * 0.65;
      g.save(); g.translate(x, y); g.rotate(Math.sin(t + q) * 0.5);
      for (const d of [-1, 1]) for (const [dy, r] of [[-0.6, 2], [0.9, 1.4]]) {
        g.fillStyle = dy < 0 ? '#d9c7a3' : '#c2ab82'; g.strokeStyle = '#3d2f22'; g.lineWidth = W * 0.22;
        g.beginPath(); g.ellipse(d * r * 0.85 * flap * W, dy * W, r * flap * W, r * 0.8 * W, d * 0.4, 0, 7); g.fill(); g.stroke();
        if (dy < 0) dot(d * r * 0.95 * flap * W, dy * W, W * 0.4, '#6b4f36');
      }
      g.fillStyle = '#4a3828'; g.beginPath(); g.ellipse(0, 0, W * 0.5, W * 1.7, 0, 0, 7); g.fill(); g.restore();
    }
  }
}
let last = 0;
function loop(ms) {
  requestAnimationFrame(loop);
  if (document.hidden || calm.matches || ms - last < (knitting ? 16 : 45)) return;
  last = ms; decorate(ms);
}
const redecorate = () => { if (calm.matches) decorate(0, true); };

base.addEventListener('click', (e) => {
  if (!cloth) return;
  const r = base.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * COLS, y = ((e.clientY - r.top) / r.height) * cloth.rows;
  const i = cloth.slots.findIndex((s) => x >= s.x && y >= s.y && x < s.x + PATCH_W && y < s.y + PATCH_H);
  if (i >= 0) openCard(state.patches[i].id);
});

// ---------- Sound ----------
let ac = null, honking = 0;
const audio = () => { ac ??= new AudioContext(); if (ac.state === 'suspended') ac.resume(); return ac; };
function blip(type, f0, f1, len, vol) {
  const a = audio(), o = a.createOscillator(), v = a.createGain(), t = a.currentTime;
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + len);
  v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(0.0001, t + len); o.connect(v).connect(a.destination); o.start(t); o.stop(t + len);
}
const tick = () => { if (voiceOn) blip('square', 2400 + Math.random() * 700, 900, 0.03, 0.03); };
$('nose').onclick = () => { honking = performance.now() + 220; blip('sawtooth', 330, 190, 0.28, 0.16); redecorate(); };

const player = new Audio();
player.onplaying = () => document.body.classList.add('speaking');
player.onpause = player.onended = player.onerror = () => document.body.classList.remove('speaking');
let aged = false;
function speak(id) {
  if (!voiceOn || !state.care.voice) return;
  const a = audio();
  if (!aged) { aged = true; quaver(a, a.createMediaElementSource(player)); }
  player.preservesPitch = false; player.defaultPlaybackRate = RATE;
  player.src = `/api/speak/${id}`;
  player.play().catch(() => document.body.classList.remove('speaking'));
}

// ---------- Rendering ----------
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const when = (iso) => new Date(iso).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const holes = (n) => `${n} moth ${n === 1 ? 'hole' : 'holes'}`;
function status(p) {
  if (p.doneAt) return p.darned ? `Done late, ${holes(p.darned)} darned` : p.kind === 'promise' ? 'Done, no holes' : 'Done';
  const n = holeCount(p);
  if (n) return `Late since ${when(p.due)}, ${holes(n)}`;
  return p.due ? `Due ${when(p.due)}` : `Knitted ${when(p.createdAt)}`;
}
const TRACE = { knit: 'Knitted', recall: 'Searched', darn: 'Darned', reschedule: 'Moved', unravel: 'Unravelled', moth: 'Moth in' };

function render(next, { animate = false } = {}) {
  const before = new Set(state?.patches.map((p) => p.id));
  state = next;
  const fresh = animate ? state.patches.filter((p) => !before.has(p.id)).map((p) => p.id) : [];
  knitting = null;
  fitCloth(); if (fresh.length) knitIn(fresh); redecorate();

  const log = $('log'); log.replaceChildren();
  for (const m of state.messages) {
    log.append(el('div', { className: `msg ${m.role === 'nana' ? 'nana-says' : 'you'}`, textContent: m.text }));
    if (m.trace?.length) log.append(el('div', { className: 'trace' }, ...m.trace.map((t) => {
      const label = `${TRACE[t.tool]} ${t.label}`;
      return t.patch && state.patches.some((p) => p.id === t.patch) ? el('button', { textContent: label, onclick: () => openCard(t.patch) }) : el('span', { textContent: label });
    })));
  }
  if (!state.messages.length) log.append(el('div', { className: 'msg nana-says', textContent: "Hello, dear. I'm Nana. Tell me things and I'll knit them into your sweater so neither of us forgets. Break a promise and the moths get it." }));
  log.scrollTop = log.scrollHeight;

  const start = $('starters'); start.replaceChildren();
  if (!state.patches.length) {
    for (const s of ['I promised Sam I would send the photos by tomorrow evening', 'My sister Ana is vegetarian and loves terrible puns'])
      start.append(el('button', { type: 'button', textContent: s, onclick: () => talk(s) }));
    start.append(el('button', { type: 'button', className: 'sample', textContent: 'Try on a sample sweater', onclick: () => act(() => api('POST', '/sample', { tz })) }));
  }

  const open = state.patches.filter((p) => p.kind === 'promise' && !p.doneAt), bad = open.filter((p) => holeCount(p));
  if (!busy) $('mood').textContent = !state.care.brain ? 'Napping. No brain connected' : bad.length ? `Shooing moths off ${bad.length} ${bad.length === 1 ? 'promise' : 'promises'}` : open.length ? `Minding ${open.length} ${open.length === 1 ? 'promise' : 'promises'}` : 'Counting stitches';
  $('wipe').disabled = !state.patches.length && !state.messages.length;

  const c = state.care, name = (v, label) => (v === 'connector' ? `${label} connector` : v ? `${label}, local key` : 'not connected');
  const label = [['Brain', name(c.brain, c.brainName)], ['Voice', name(c.voice, 'Deepgram')], ['Long memory', name(c.memory, 'Pinecone')]];
  if (c.brain === 'connector') label.push(['Keys kept here', 'none']);
  if (state.public) label.push(['Shared machine', 'tell her no secrets']);
  $('care').replaceChildren(...label.flatMap(([a, b]) => [el('dt', { textContent: a }), el('dd', { textContent: b })]));

  $('mic').disabled = !c.voice || !navigator.mediaDevices; $('mic').title = c.voice ? '' : 'Needs the Deepgram connector';
  $('voice').disabled = !c.voice; $('voice').title = $('mic').title; showVoice();

  $('book').hidden = !state.patches.length;
  $('patterns').replaceChildren(...[...state.patches].reverse().map((p) => {
    const cv = el('canvas'); paintPatch(cv, p, 54); cv.setAttribute('aria-hidden', 'true');
    return el('li', {}, el('button', { onclick: () => openCard(p.id) }, cv, el('span', {}, p.title, el('small', { textContent: status(p), className: !p.doneAt && holeCount(p) ? 'late' : '' }))));
  }));
}
function showVoice() { const on = voiceOn && !!state?.care.voice; $('voice').setAttribute('aria-pressed', on); $('voice').textContent = on ? 'Voice on' : 'Voice off'; }

let carded = null;
function openCard(id) {
  const p = state.patches.find((x) => x.id === id); if (!p) return;
  carded = id; paintPatch($('card-patch'), p, 200);
  $('card-title').textContent = p.title; $('card-text').textContent = p.text; $('card-when').textContent = status(p);
  $('card-done').hidden = !!p.doneAt || p.kind !== 'promise';
  if (!$('card').open) $('card').showModal();
}
$('card-close').onclick = () => $('card').close();
$('card').onclick = (e) => { if (e.target === $('card')) $('card').close(); };
$('card-done').onclick = () => { $('card').close(); act(() => api('POST', `/patches/${carded}/done`)); };
$('card-unravel').onclick = () => { if (!confirm('Unravel this patch? Nana will forget it for good.')) return; $('card').close(); act(() => api('DELETE', `/patches/${carded}`)); };

// ---------- Doing things ----------
async function act(fn, opts) {
  if (busy) return; busy = true; oops();
  try { const next = await fn(); busy = false; render(next, opts); return true; }
  catch (e) { busy = false; oops(e); return false; }
}
async function talk(text) {
  text = text.trim(); if (!text || busy) return;
  const box = $('text'); box.value = ''; $('send').disabled = true; $('mood').textContent = 'Thinking and knitting';
  $('starters').replaceChildren();
  $('log').append(el('div', { className: 'msg you', textContent: text })); $('log').scrollTop = 1e9;
  const ok = await act(() => api('POST', '/talk', { text, tz }), { animate: true });
  $('send').disabled = false;
  if (ok) { const m = state.messages.at(-1); if (m?.role === 'nana') speak(m.id); }
  else {
    const failure = $('oops').textContent;
    // She may have knitted something before dropping the stitch.
    const now = await api('GET', '/sweater').catch(() => state); render(now, { animate: true });
    if (!box.value) box.value = text; oops(new Error(failure));
  }
}
$('say').onsubmit = (e) => { e.preventDefault(); talk($('text').value); };
$('text').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); talk($('text').value); } };
$('voice').onclick = () => { voiceOn = !voiceOn; localStorage.voice = voiceOn ? 'on' : 'off'; if (!voiceOn) player.pause(); else { audio(); const m = state.messages.findLast((x) => x.role === 'nana'); if (m) speak(m.id); } showVoice(); };
$('lights').onclick = () => { lightsOn = !lightsOn; localStorage.lights = lightsOn ? 'on' : 'off'; $('lights').setAttribute('aria-pressed', lightsOn); redecorate(); };
$('lights').setAttribute('aria-pressed', lightsOn);
$('wipe').onclick = () => { if (confirm('Unravel the whole sweater? Every patch and message is deleted for good.')) act(() => api('DELETE', '/sweater')); };
$('save').onclick = () => {
  const c = el('canvas'), pad = 40; c.width = base.width + pad * 2; c.height = base.height + pad * 2;
  const g = c.getContext('2d'); g.fillStyle = '#0f5a5e'; g.fillRect(0, 0, c.width, c.height); g.drawImage(base, pad, pad); g.drawImage(fuss, pad, pad);
  c.toBlob((b) => { const a = el('a', { href: URL.createObjectURL(b), download: 'my-horrible-sweater.png' }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); });
};

let rec = null;
$('mic').onclick = async () => {
  if (rec) return rec.stop();
  if (busy) return;
  oops(); player.pause();
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch { return oops(new Error('Nana needs your microphone. Allow it in the browser, or type instead.')); }
  const bits = []; rec = new MediaRecorder(stream, { audioBitsPerSecond: 32000 });
  rec.ondataavailable = (e) => bits.push(e.data);
  const limit = setTimeout(() => rec?.stop(), 60e3);
  rec.onstop = async () => {
    const type = rec.mimeType || 'audio/webm'; clearTimeout(limit); rec = null; stream.getTracks().forEach((t) => t.stop());
    $('mic').classList.remove('on'); $('mic').textContent = 'Talk'; $('mic').disabled = true; $('mood').textContent = 'Cupping an ear';
    try {
      const { text } = await api('POST', '/listen', new Blob(bits, { type }), { 'content-type': type });
      if (!text) throw new Error("Nana didn't catch that. Try again, a bit louder.");
      $('mic').disabled = false; await talk(text);
    } catch (e) { render(state); oops(e); }
    $('mic').disabled = false;
  };
  rec.start(); $('mic').classList.add('on'); $('mic').textContent = 'Stop'; $('mood').textContent = 'Listening';
};

// Refresh on return instead of polling: polling would stop the Sprite from ever sleeping.
document.addEventListener('visibilitychange', () => { if (!document.hidden && state && !busy && !rec) act(() => api('GET', '/sweater')); });
let rs; new ResizeObserver(() => { clearTimeout(rs); rs = setTimeout(() => { fitCloth(); redecorate(); }, 80); }).observe($('sweater'));
calm.addEventListener('change', redecorate);

act(() => api('GET', '/sweater'));
requestAnimationFrame(loop);
