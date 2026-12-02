'use strict';
// Phantom Rush relay: static file server + a tiny dependency-free WebSocket relay.
// A TV page opens a room; phones join it as controllers. Phone input is forwarded
// to the TV, TV state is broadcast to the phones.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const PORT = process.env.PORT || 3000;
const PUB = path.resolve(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
};
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_FRAME = 64 * 1024;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const MAX_PADS_PER_ROOM = 8;

// ---------- minimal RFC 6455 connection ----------
class Conn {
  constructor(socket) {
    this.s = socket;
    this.buf = Buffer.alloc(0);
    this.closed = false;
    this.onmsg = () => {};
    this.onclose = () => {};
    socket.setNoDelay(true);
    socket.on('data', (d) => { this.buf = Buffer.concat([this.buf, d]); this.parse(); });
    socket.on('close', () => this.end());
    socket.on('error', () => this.end());
  }
  parse() {
    for (;;) {
      const b = this.buf;
      if (b.length < 2) return;
      const op = b[0] & 15;
      let len = b[1] & 127;
      let off = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (b.length < 10) return; len = Number(b.readBigUInt64BE(2)); off = 10; }
      const masked = (b[1] & 128) !== 0;
      if (masked) off += 4;
      if (len > MAX_FRAME) { this.s.destroy(); return; }
      if (b.length < off + len) return;
      let payload = b.subarray(off, off + len);
      if (masked) {
        const m = b.subarray(off - 4, off);
        const out = Buffer.allocUnsafe(len);
        for (let i = 0; i < len; i++) out[i] = payload[i] ^ m[i & 3];
        payload = out;
      }
      this.buf = b.subarray(off + len);
      if (op === 8) { this.send(Buffer.alloc(0), 8); this.s.end(); return; }
      if (op === 9) { this.send(payload, 10); continue; }
      if (op === 1) this.onmsg(payload.toString('utf8'));
    }
  }
  send(data, op = 1) {
    if (this.closed) return;
    const p = Buffer.isBuffer(data) ? data : Buffer.from(String(data));
    let h;
    if (p.length < 126) h = Buffer.from([0x80 | op, p.length]);
    else if (p.length < 65536) { h = Buffer.alloc(4); h[0] = 0x80 | op; h[1] = 126; h.writeUInt16BE(p.length, 2); }
    else { h = Buffer.alloc(10); h[0] = 0x80 | op; h[1] = 127; h.writeBigUInt64BE(BigInt(p.length), 2); }
    this.s.write(Buffer.concat([h, p]));
  }
  json(o) { this.send(JSON.stringify(o)); }
  end() {
    if (this.closed) return;
    this.closed = true;
    this.onclose();
  }
}

// ---------- rooms ----------
const rooms = new Map(); // code -> { tv: Conn, pads: Map<id, Conn>, next: number }

function newCode() {
  for (let tries = 0; tries < 1000; tries++) {
    let c = '';
    for (let i = 0; i < 4; i++) c += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
    if (!rooms.has(c)) return c;
  }
  throw new Error('no room codes left');
}

function lanHosts() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const i of list || []) if (i.family === 'IPv4' && !i.internal) out.push(i.address);
  }
  return out;
}

const num = (v, lo, hi) => (typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0);

function handleTv(c) {
  const code = newCode();
  const room = { tv: c, pads: new Map(), next: 1 };
  rooms.set(code, room);
  c.json({ t: 'room', code, hosts: lanHosts(), port: PORT });
  c.onmsg = (raw) => {
    if (raw.length > 2000) return;
    for (const p of room.pads.values()) p.send(raw); // TV -> all phones
  };
  c.onclose = () => {
    for (const p of room.pads.values()) { p.json({ t: 'tvgone' }); p.s.end(); }
    rooms.delete(code);
  };
}

function handlePad(c, code) {
  const room = rooms.get(code);
  if (!room) { c.json({ t: 'err', msg: 'Room not found. Check the code on the TV.' }); c.s.end(); return; }
  if (room.pads.size >= MAX_PADS_PER_ROOM) { c.json({ t: 'err', msg: 'Room is full.' }); c.s.end(); return; }
  const id = room.next++;
  room.pads.set(id, c);
  c.json({ t: 'hello', id });
  room.tv.json({ t: 'join', id });
  c.onmsg = (raw) => {
    if (raw.length > 500) return;
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    // Whitelist and sanitise: the TV only ever sees these shapes.
    if (m.t === 'in') room.tv.json({ t: 'in', id, steer: num(m.steer, -1, 1), gas: m.gas === true, brake: m.brake === true });
    else if (m.t === 'start') room.tv.json({ t: 'start', id });
  };
  c.onclose = () => {
    room.pads.delete(id);
    if (!room.tv.closed) room.tv.json({ t: 'leave', id });
  };
}

// ---------- http ----------
const server = http.createServer((req, res) => {
  let u;
  try { u = new URL(req.url, 'http://x'); } catch { res.writeHead(400).end(); return; }
  let p = decodeURIComponent(u.pathname);
  if (p === '/healthz') { res.writeHead(200).end('ok'); return; }
  if (p === '/') p = '/tv.html';
  if (p === '/pad') p = '/pad.html';
  const file = path.resolve(PUB, '.' + path.normalize('/' + p));
  if (file !== PUB && !file.startsWith(PUB + path.sep)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found'); return; }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
});

server.on('upgrade', (req, socket) => {
  let u;
  try { u = new URL(req.url, 'http://x'); } catch { socket.destroy(); return; }
  const key = req.headers['sec-websocket-key'];
  if (u.pathname !== '/ws' || !key || String(req.headers.upgrade).toLowerCase() !== 'websocket') { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  const c = new Conn(socket);
  const role = u.searchParams.get('role');
  if (role === 'tv') handleTv(c);
  else if (role === 'pad') handlePad(c, String(u.searchParams.get('room') || '').toUpperCase().slice(0, 8));
  else socket.destroy();
});

if (require.main === module) {
  server.listen(PORT, '0.0.0.0', () => {
    console.log('Phantom Rush listening on port ' + PORT);
    console.log('TV page:  http://localhost:' + PORT + '/');
    for (const h of lanHosts()) console.log('LAN:      http://' + h + ':' + PORT + '/');
  });
}
module.exports = { server, rooms };
