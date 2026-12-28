import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { fakeGateway, toolCall } from './fake-gateway.js';
import { startNana } from './helpers.js';

const motif = { background: 'P', rows: Array(11).fill('RRRRRR.......') };
const lastIsTool = (j) => j.messages.at(-1).role === 'tool';

async function rig(t, gw, env) {
  const gateway = await fakeGateway(gw);
  const nana = await startNana({ NANA_GATEWAY_URL: gateway.url, ...env });
  t.after(async () => { gateway.close(); await nana.stop(); });
  return { gateway, nana };
}

test('knits, recalls through Pinecone, darns and unravels', async (t) => {
  let id;
  const { gateway, nana } = await rig(t, { brain: (j) => {
    if (lastIsTool(j)) return { content: 'Done, dear.' };
    const said = j.messages.at(-1).content;
    if (said.startsWith('promise')) return toolCall('knit', { title: 'Call Priya', text: 'Call Priya about the flat', kind: 'promise', due: '2020-01-01T18:00:00Z', motif });
    if (said.startsWith('when')) return toolCall('recall', { query: 'Priya' });
    if (said.startsWith('did')) return toolCall('darn', { patch_id: id });
    return toolCall('unravel', { patch_id: id });
  } });
  let r = await nana.api('POST', '/talk', { text: 'promise', tz: 'Asia/Kolkata' });
  assert.equal(r.status, 200);
  id = r.json.patches[0].id;
  assert.deepEqual(r.json.patches[0].motif, motif);
  assert.equal(r.json.messages.at(-1).text, 'Done, dear.');
  assert.match(gateway.calls[0].json.messages[0].content, /Asia\/Kolkata/);
  assert.ok(gateway.calls.every((c) => !c.headers.authorization), 'no credential leaves the Sprite');

  r = await nana.api('GET', '/sweater');
  assert.match(r.json.messages.at(-1).text, /moth/i);
  const count = r.json.messages.length;
  assert.equal((await nana.api('GET', '/sweater')).json.messages.length, count, 'nags once');

  r = await nana.api('POST', '/talk', { text: 'when' });
  assert.match(r.json.messages.at(-1).trace[0].label, /Pinecone/);
  assert.equal(gateway.index.docs.get('mine').get(id).memory, 'Call Priya. Call Priya about the flat');

  r = await nana.api('POST', '/talk', { text: 'did it' });
  assert.ok(r.json.patches[0].doneAt); assert.equal(r.json.patches[0].darned, 9);
  r = await nana.api('POST', '/talk', { text: 'forget it' });
  assert.equal(r.json.patches.length, 0); assert.equal(gateway.index.docs.get('mine').size, 0);
});

test('a bad tool call is reported to the model, not to the user', async (t) => {
  let seen;
  const { nana } = await rig(t, { providers: ['openrouter'], brain: (j) => lastIsTool(j) ? (seen = j.messages.at(-1).content, { content: 'Hm.' }) : toolCall('knit', { title: 'a', text: 'b', kind: 'promise', due: 'tomorrow', motif }) });
  const r = await nana.api('POST', '/talk', { text: 'hi' });
  assert.equal(r.status, 200); assert.match(seen, /ISO 8601/); assert.equal(r.json.patches.length, 0);
});

test('a provider failure is a clear error and loses nothing', async (t) => {
  const { nana } = await rig(t, { providers: ['openrouter'], brain: (j) => lastIsTool(j) ? { status: 402 } : toolCall('knit', { title: 'Keep me', text: 'Keep me', kind: 'memory', motif }) });
  const r = await nana.api('POST', '/talk', { text: 'hi' });
  assert.equal(r.status, 502); assert.match(r.json.error, /openrouter.*402/);
  assert.equal((await nana.api('GET', '/sweater')).json.patches[0].title, 'Keep me');
});

test('finds the chat path when the connector wants a prefix', async (t) => {
  const { nana } = await rig(t, { providers: ['openrouter'], openrouterPrefix: '/v1', brain: () => ({ content: 'Hello.' }) });
  assert.equal((await nana.api('POST', '/talk', { text: 'hi' })).json.messages.at(-1).text, 'Hello.');
});

test('hears and speaks through Deepgram, only her own words', async (t) => {
  const { gateway, nana } = await rig(t, { brain: () => ({ content: 'Hello.' }) });
  assert.match((await nana.api('POST', '/listen', Buffer.from('x'), { 'content-type': 'audio/webm;codecs=opus' })).json.text, /Priya/);
  assert.equal(gateway.calls[0].query.get('language'), 'en'); assert.equal(gateway.calls[0].query.get('detect_language'), null);
  assert.equal((await nana.api('POST', '/listen', Buffer.from('x'), { 'content-type': 'text/plain' })).status, 415);
  const { json } = await nana.api('POST', '/talk', { text: 'hi' });
  const [you, her] = json.messages;
  for (let i = 0; i < 2; i++) assert.equal((await nana.api('GET', `/speak/${her.id}`)).buf.toString(), 'ID3fake');
  assert.equal(gateway.calls.filter((c) => c.path === '/v2/speak').length, 1, 'cached');
  const bit = await nana.api('GET', `/speak/${her.id}`, null, { range: 'bytes=0-1' });
  assert.equal(bit.status, 206); assert.equal(bit.buf.toString(), 'ID'); assert.equal(bit.res.headers.get('content-range'), 'bytes 0-1/7');
  const second = (await nana.api('POST', '/talk', { text: 'again' })).json.messages.at(-1);
  assert.equal((await nana.api('GET', `/speak/${second.id}`, null, { range: 'bytes=0-1' })).status, 206, 'Safari asks for a piece first');
  assert.equal((await nana.api('GET', `/speak/${you.id}`)).status, 404);
});

const hello = { providers: ['openrouter'], brain: () => ({ content: 'Hello.' }) };
const from = (ip) => ({ 'fly-client-ip': ip });

test('a visitor limit survives new cookies, forged addresses and a restart', async (t) => {
  const { gateway, nana } = await rig(t, hello, { NANA_PUBLIC: '1', NANA_BRAIN_DAILY: '40' });
  await nana.api('POST', '/talk', { text: 'one' }, from('9.9.9.9'));
  nana.forgetCookie();
  assert.equal((await nana.api('GET', '/sweater')).json.messages.length, 0, 'separate sweaters');
  writeFileSync(join(nana.data, 'meter.json'), JSON.stringify((() => {
    const m = JSON.parse(readFileSync(join(nana.data, 'meter.json'), 'utf8'));
    assert.ok(!JSON.stringify(m).includes('9.9.9.9'), 'no address on disk');
    for (const k in m.used) if (k.startsWith('brain')) m.used[k] = 12; // twelve calls, the visitor's whole share
    return m;
  })()));
  const again = await startNana({ NANA_GATEWAY_URL: gateway.url, NANA_PUBLIC: '1', NANA_BRAIN_DAILY: '40', NANA_DATA: nana.data });
  t.after(again.stop);
  const r = await again.api('POST', '/talk', { text: 'I like tea' }, { ...from('9.9.9.9'), 'x-forwarded-for': '1.2.3.4' });
  assert.equal(r.status, 200); assert.match(r.json.messages.at(-1).text, /worn me out/); assert.equal(r.json.patches.length, 1);
  assert.equal(gateway.calls.length, 1, 'no model call past the limit');
  again.forgetCookie();
  assert.equal((await again.api('POST', '/talk', { text: 'hi' }, from('8.8.8.8'))).json.messages.at(-1).text, 'Hello.');
});

test('the whole day has a budget, counted in model calls', async (t) => {
  const { gateway, nana } = await rig(t, { providers: ['openrouter'], brain: (j) => lastIsTool(j) ? { content: 'Ok.' } : toolCall('knit', { title: 'a', text: 'b', kind: 'memory', motif }) }, { NANA_BRAIN_DAILY: '3' });
  assert.equal((await nana.api('POST', '/talk', { text: 'one' })).json.messages.at(-1).text, 'Ok.');
  const r = await nana.api('POST', '/talk', { text: 'two' });
  assert.match(r.json.messages.at(-1).text, /hooves gave out/); assert.equal(r.json.patches.length, 2);
  assert.match((await nana.api('POST', '/talk', { text: 'three' })).json.messages.at(-1).text, /until tomorrow/);
  assert.equal(gateway.calls.length, 3);
});

test('bursts are slowed down', async (t) => {
  const { gateway, nana } = await rig(t, hello, { NANA_PUBLIC: '1', NANA_BRAIN_DAILY: '900' });
  const seen = []; for (let i = 0; i < 9; i++) seen.push((await nana.api('POST', '/talk', { text: 'hi' }, from('9.9.9.9'))).status);
  assert.deepEqual(seen, [...Array(8).fill(200), 429]); assert.equal(gateway.calls.length, 8);
  let last; for (let i = 0; i < 125; i++) last = (await nana.api('GET', '/sweater', null, from('7.7.7.7'))).status;
  assert.equal(last, 429);
});

test('long recordings use up the voice budget, and big ones are refused', async (t) => {
  const { gateway, nana } = await rig(t, { ...hello, seconds: 600, providers: ['openrouter', 'deepgram'] }, { NANA_PUBLIC: '1' });
  const hear = (b) => nana.api('POST', '/listen', b, { 'content-type': 'audio/webm' });
  assert.equal((await hear(Buffer.alloc(1.3e6))).status, 413);
  assert.equal((await hear(Buffer.from('x'))).status, 200);
  assert.equal((await hear(Buffer.from('x'))).status, 429);
  assert.equal(gateway.calls.length, 1);
});

test('throwaway cookies cannot fill the disk', async (t) => {
  const { nana } = await rig(t, hello, { NANA_PUBLIC: '1' });
  let last; for (let i = 0; i < 11; i++) { nana.forgetCookie(); last = await nana.api('POST', '/sample', {}); }
  assert.equal(last.status, 429); assert.equal(readdirSync(join(nana.data, 'sweaters')).length, 10);
  nana.forgetCookie();
  assert.equal((await nana.api('DELETE', '/patches/aaaaaaaaaa')).status, 404);
  assert.equal(readdirSync(join(nana.data, 'sweaters')).length, 10);
});

test('only free models, unless paid ones are allowed on purpose', async (t) => {
  const ask = async (env, gw = hello) => { const { gateway, nana } = await rig(t, gw, env); const r = await nana.api('POST', '/talk', { text: 'hi' }); return { json: gateway.calls[0]?.json, r }; };
  const [custom, sneaky, paid, claude] = await Promise.all([
    ask({}, { ...hello, custom: true }), ask({ NANA_MODEL: 'anthropic/claude-opus-5.6' }),
    ask({ NANA_MODEL: 'anthropic/claude-sonnet-5.6', NANA_ALLOW_PAID: '1' }), ask({ NANA_PUBLIC: '1' }, { ...hello, providers: ['claude'] }),
  ]);
  for (const { json } of [custom, sneaky]) {
    assert.ok(json.models.length && json.models.every((m) => /:free$|^openrouter\/free$/.test(m)));
    assert.deepEqual(json.provider.max_price, { prompt: 0, completion: 0 });
  }
  assert.deepEqual(paid.json.models, ['anthropic/claude-sonnet-5.6']);
  assert.equal(claude.json, undefined); assert.equal(claude.r.json.care.brain, null);
});

test('when OpenRouter says it has had enough, she naps instead of failing', async (t) => {
  const { nana } = await rig(t, { providers: ['openrouter'], brain: () => ({ status: 429 }) });
  const r = await nana.api('POST', '/talk', { text: 'I like tea' });
  assert.equal(r.status, 200); assert.match(r.json.messages.at(-1).text, /at once/); assert.equal(r.json.patches.length, 1);
});

test('works as a notebook with no connectors, and guards its doors', async (t) => {
  const nana = await startNana(); t.after(nana.stop);
  let r = await nana.api('POST', '/talk', { text: 'Leo likes wooden trains' });
  assert.equal(r.json.care.brain, null); assert.equal(r.json.patches.length, 1);
  assert.match((await nana.api('POST', '/talk', { text: 'what trains does Leo like?' })).json.messages.at(-1).text, /wooden trains/);
  assert.equal((await nana.api('POST', '/talk', { text: 'x' }, { 'x-nana': '0' })).status, 403);
  assert.equal((await nana.api('POST', '/tick')).status, 403);
  assert.equal((await fetch(`http://127.0.0.1:${nana.port}/..%2fpackage.json`)).status, 404);
  assert.equal((await nana.api('POST', '/sample', {})).status, 409);
  await nana.api('DELETE', '/sweater');
  r = await nana.api('POST', '/sample', { tz: 'Europe/London' });
  assert.equal(r.json.patches.length, 12); assert.ok(r.json.sample);
});

test('the hourly tick notices moths', async (t) => {
  const { nana } = await rig(t, { providers: ['openrouter'], brain: (j) => lastIsTool(j) ? { content: 'Ok.' } : toolCall('knit', { title: 'Late', text: 'Late', kind: 'promise', due: '2020-01-01T00:00:00Z', motif }) });
  await nana.api('POST', '/talk', { text: 'hi' });
  const { stdout } = await promisify(execFile)(process.execPath, [fileURLToPath(new URL('../scripts/tick.js', import.meta.url))], { env: nana.env });
  assert.match(stdout, /^200 .*"moths":1/);
});

test('thinks through a Claude connector when there is no OpenRouter', async (t) => {
  const thought = { type: 'thinking', thinking: '', signature: 'sig' };
  const use = (id, title) => ({ type: 'tool_use', id, name: 'knit', input: { title, text: title, kind: 'memory', motif } });
  const { gateway, nana } = await rig(t, { providers: ['claude'], brain: (j) => Array.isArray(j.messages.at(-1).content)
    ? { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Two more patches.' }] }
    : { stop_reason: 'tool_use', content: [thought, use('a', 'Cats'), use('b', 'Dogs')] } });
  const r = await nana.api('POST', '/talk', { text: 'I like cats and dogs' });
  assert.equal(r.status, 200); assert.equal(r.json.patches.length, 2); assert.equal(r.json.care.brainName, 'Claude');
  const [one, two] = gateway.calls.map((c) => c.json);
  assert.equal(one.model, 'claude-sonnet-5-6'); assert.match(one.system, /Nana Purl/); assert.equal(one.tools[0].input_schema.type, 'object');
  assert.deepEqual(two.messages.at(-2).content[0], thought);
  assert.deepEqual(two.messages.at(-1).content.map((b) => b.tool_use_id), ['a', 'b']);
  assert.deepEqual(two.tools, one.tools); assert.equal(two.system, one.system);
});

test('Claude is made to answer on the last step, and a cut-off tool call is never run', async (t) => {
  const { gateway, nana } = await rig(t, { providers: ['anthropic'], brain: (j) => j.tool_choice?.type === 'none'
    ? { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Enough.' }] }
    : j.messages.at(-1).content === 'cut' ? { stop_reason: 'max_tokens', content: [{ type: 'tool_use', id: 'x', name: 'knit', input: { title: 'Half' } }] }
    : { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'r', name: 'recall', input: { query: 'x' } }] } });
  const r = await nana.api('POST', '/talk', { text: 'loop' });
  assert.equal(r.status, 200); assert.equal(gateway.calls.length, 4);
  const cut = await nana.api('POST', '/talk', { text: 'cut' });
  assert.equal(cut.status, 502); assert.equal((await nana.api('GET', '/sweater')).json?.patches?.length ?? 0, 0);
});

test('a broken model is not mistaken for a wrong path', async (t) => {
  const { gateway, nana } = await rig(t, { providers: ['openrouter'], brain: () => ({ status: 404, message: 'Provider returned error' }) });
  assert.equal((await nana.api('POST', '/talk', { text: 'hi' })).status, 502); assert.equal(gateway.calls.length, 1);
});

test('replies are spoken a sentence at a time, with nothing lost', async () => {
  const { sentences } = await import('../src/connectors.js');
  assert.deepEqual(sentences("Oh, dear. Ana's in the wool now. Bring her round!"), ["Oh, dear. Ana's in the wool now.", 'Bring her round!']);
  assert.deepEqual(sentences('No full stop here'), ['No full stop here']);
  const long = Array(9).fill('This is one whole sentence of wool.').join(' ');
  assert.equal(sentences(long).length, 4); assert.equal(sentences(long).join(' '), long);
});
