// Run hourly by a Sprites automation: lets the moths in and posts the morning letter.
import { readFile } from 'node:fs/promises';
const data = process.env.NANA_DATA ?? new URL('../data', import.meta.url).pathname;
const base = `http://127.0.0.1:${process.env.PORT ?? 8080}`;
// The Sprite may have just woken, so give the server a moment.
for (let i = 0; ; i++) {
  try { if ((await fetch(`${base}/healthz`)).ok) break; } catch { /* not up yet */ }
  if (i >= 40) { console.error('server is not answering'); process.exit(1); }
  await new Promise((r) => setTimeout(r, 500));
}
const token = await readFile(`${data}/.tick-token`, 'utf8');
const res = await fetch(`${base}/api/tick`, { method: 'POST', headers: { 'x-tick-token': token } });
console.log(res.status, await res.text());
process.exit(res.ok ? 0 : 1);
