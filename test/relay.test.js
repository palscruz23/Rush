'use strict';
// End-to-end check of the relay using Node's built-in WebSocket client.
const assert = require('assert');
const { server } = require('../server');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function open(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.inbox = [];
    ws.onmessage = (e) => ws.inbox.push(JSON.parse(e.data));
    ws.onopen = () => resolve(ws);
    ws.onerror = reject;
  });
}
async function next(ws, t) {
  for (let i = 0; i < 50; i++) {
    const k = ws.inbox.findIndex((m) => m.t === t);
    if (k >= 0) return ws.inbox.splice(k, 1)[0];
    await wait(20);
  }
  throw new Error('timeout waiting for ' + t);
}

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'ws://127.0.0.1:' + server.address().port + '/ws';

  const tv = await open(base + '?role=tv');
  const room = await next(tv, 'room');
  assert.match(room.code, /^[A-Z]{4}$/);

  const pad = await open(base + '?role=pad&room=' + room.code.toLowerCase());
  const hello = await next(pad, 'hello');
  const join = await next(tv, 'join');
  assert.strictEqual(join.id, hello.id);

  pad.send(JSON.stringify({ t: 'in', steer: 5, gas: true, brake: 'yes' }));
  const inp = await next(tv, 'in');
  assert.deepStrictEqual(inp, { t: 'in', id: hello.id, steer: 1, gas: true, brake: false }); // clamped and sanitised

  pad.send(JSON.stringify({ t: 'evil', cmd: 'x' }));
  pad.send('not json');
  pad.send(JSON.stringify({ t: 'start' }));
  const st = await next(tv, 'start');
  assert.strictEqual(st.id, hello.id);
  assert.ok(!tv.inbox.some((m) => m.t === 'evil'));

  tv.send(JSON.stringify({ t: 'state', s: 'race', kmh: 120 }));
  const state = await next(pad, 'state');
  assert.strictEqual(state.kmh, 120);

  const bad = await open(base + '?role=pad&room=ZZZZ');
  const err = await next(bad, 'err');
  assert.ok(err.msg);

  pad.close();
  const leave = await next(tv, 'leave');
  assert.strictEqual(leave.id, hello.id);

  // static files and traversal guard
  const port = server.address().port;
  const ok = await fetch('http://127.0.0.1:' + port + '/');
  assert.strictEqual(ok.status, 200);
  const trav = await fetch('http://127.0.0.1:' + port + '/..%2fserver.js');
  assert.ok(trav.status === 403 || trav.status === 404);
  const body = await trav.text();
  assert.ok(!body.includes('createHash'));

  tv.close(); bad.close();
  console.log('relay tests passed');
  server.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
