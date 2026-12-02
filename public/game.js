'use strict';
// Phantom Rush: pseudo-3D arcade racer for the TV. Phones connect as controllers.
// Rendering approach: classic segment-projection road (OutRun style).
(() => {
  const W = 640, H = 360;
  const cv = document.getElementById('c');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  // ---------- tunables ----------
  const segLen = 200, roadW = 2000, rumbleLen = 3, lanes = 3;
  const camH = 1000, camDepth = 1 / Math.tan((100 / 2) * Math.PI / 180);
  const drawDist = 200, fogDensity = 5;
  const maxSpeed = segLen * 60;
  const accel = maxSpeed / 5, brakeDec = -maxSpeed, coastDec = -maxSpeed / 5;
  const offDec = -maxSpeed / 2, offLimit = maxSpeed / 4;
  const centrifugal = 0.3;
  const playerZ = camH * camDepth;
  const CAR_W = 0.24;           // car width in half-road units
  const LAPS = 3, START_TIME = 55, LAP_BONUS = 30;
  const FOG = '#2a1245';

  const COLORS = {
    light: { road: '#6f6f80', grass: '#244a24', rumble: '#ff7a00', lane: '#e0e0f0' },
    dark:  { road: '#666678', grass: '#1c3a1c', rumble: '#151515' },
    start: { road: '#ffffff', grass: '#244a24', rumble: '#ffffff' },
    finish:{ road: '#000000', grass: '#1c3a1c', rumble: '#000000' },
  };

  // ---------- helpers ----------
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, p) => a + (b - a) * p;
  const easeIn = (a, b, p) => a + (b - a) * Math.pow(p, 2);
  const easeInOut = (a, b, p) => a + (b - a) * ((-Math.cos(p * Math.PI) / 2) + 0.5);
  const fogAt = (p) => 1 / Math.pow(Math.E, p * p * fogDensity);
  let seed = 1337;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

  // ---------- track ----------
  let segments = [];
  let trackLength = 0;
  const lastY = () => (segments.length === 0 ? 0 : segments[segments.length - 1].p2.world.y);

  function addSegment(curve, y) {
    const n = segments.length;
    segments.push({
      index: n,
      p1: { world: { y: lastY(), z: n * segLen }, camera: {}, screen: {} },
      p2: { world: { y, z: (n + 1) * segLen }, camera: {}, screen: {} },
      curve, sprites: [], looped: false, fog: 0, clip: 0,
      color: Math.floor(n / rumbleLen) % 2 ? COLORS.dark : COLORS.light,
    });
  }
  function addRoad(enter, hold, leave, curve, hill) {
    const startY = lastY(), endY = startY + hill * segLen, total = enter + hold + leave;
    for (let n = 0; n < enter; n++) addSegment(easeIn(0, curve, n / enter), easeInOut(startY, endY, n / total));
    for (let n = 0; n < hold; n++) addSegment(curve, easeInOut(startY, endY, (enter + n) / total));
    for (let n = 0; n < leave; n++) addSegment(easeInOut(curve, 0, n / leave), easeInOut(startY, endY, (enter + hold + n) / total));
  }
  const L = { S: 25, M: 50, L: 100 }, HILL = { LOW: 20, MED: 40, HIGH: 60 }, CURVE = { EASY: 2, MED: 4, HARD: 6 };
  const straight = (n = L.M) => addRoad(n, n, n, 0, 0);
  const hill = (n, h) => addRoad(n, n, n, 0, h);
  const curve = (n, c, h = 0) => addRoad(n, n, n, c, h);
  function rollingHills(n = L.S, h = HILL.LOW) {
    addRoad(n, n, n, 0, h / 2); addRoad(n, n, n, 0, -h); addRoad(n, n, n, 0, h);
    addRoad(n, n, n, 0, 0); addRoad(n, n, n, 0, h / 2); addRoad(n, n, n, 0, 0);
  }
  function sCurves() {
    addRoad(L.M, L.M, L.M, -CURVE.EASY, 0); addRoad(L.M, L.M, L.M, CURVE.MED, 0);
    addRoad(L.M, L.M, L.M, CURVE.EASY, 0); addRoad(L.M, L.M, L.M, -CURVE.EASY, 0);
    addRoad(L.M, L.M, L.M, -CURVE.MED, 0);
  }

  function buildTrack() {
    segments = [];
    straight(L.S);
    rollingHills();
    sCurves();
    curve(L.M, CURVE.MED, HILL.LOW);
    hill(L.M, HILL.HIGH);
    curve(L.L, -CURVE.MED, HILL.MED);
    straight(L.M);
    curve(L.M, CURVE.HARD, -HILL.LOW);
    hill(L.M, -HILL.MED);
    sCurves();
    // Return to ground level so the lap loops seamlessly.
    addRoad(L.M, L.L, L.M, 0, -lastY() / segLen);
    straight(L.S);
    for (let i = 0; i < rumbleLen; i++) {
      segments[i].color = COLORS.start;
      segments[segments.length - 1 - i].color = COLORS.finish;
    }
    trackLength = segments.length * segLen;
    addScenery();
  }

  // ---------- scenery & traffic ----------
  const SCENERY = ['pumpkin', 'tomb', 'tree', 'tree', 'lamp', 'pumpkin'];
  function addScenery() {
    seed = 99;
    for (let n = 10; n < segments.length - 10; n += 4 + Math.floor(rnd() * 5)) {
      const kind = SCENERY[Math.floor(rnd() * SCENERY.length)];
      const side = rnd() < 0.5 ? -1 : 1;
      const off = side * (1.35 + rnd() * (kind === 'tree' ? 3.5 : 1.2));
      segments[n].sprites.push({ kind, offset: off, size: kind === 'tree' ? 0.7 : kind === 'lamp' ? 0.35 : 0.3 });
    }
    // Rows of glowing pumpkins close to the road, which are also hittable.
    for (let n = 30; n < segments.length - 30; n += 60 + Math.floor(rnd() * 40)) {
      segments[n].sprites.push({ kind: 'pumpkin', offset: -1.25, size: 0.3 });
      segments[n + 2].sprites.push({ kind: 'tomb', offset: 1.25, size: 0.3 });
    }
  }
  let cars = [];
  const CAR_COLORS = ['#e53935', '#43a047', '#fdd835', '#1e88e5', '#ab47bc', '#eceff1', '#ff7043'];
  function addTraffic() {
    seed = 4242; cars = [];
    for (let i = 0; i < 50; i++) {
      cars.push({
        z: Math.floor(rnd() * segments.length) * segLen,
        offset: [-0.67, 0, 0.67][Math.floor(rnd() * 3)] + (rnd() - 0.5) * 0.2,
        speed: maxSpeed / 5 + rnd() * maxSpeed / 3.2,
        color: CAR_COLORS[Math.floor(rnd() * CAR_COLORS.length)],
      });
    }
  }
  const segAt = (z) => segments[((Math.floor(z / segLen) % segments.length) + segments.length) % segments.length];
  const wrapZ = (z) => { while (z < 0) z += trackLength; return z % trackLength; };

  // ---------- game state ----------
  let state = 'lobby'; // lobby | ready | countdown | race | over
  let position = 0, speed = 0, playerX = 0, skyOff = 0, hillOff = 0;
  let lap = 1, lapStart = 0, raceTime = 0, timeLeft = START_TIME, bestLap = null, lastLap = null;
  let countdown = 3, shake = 0, toast = '', toastT = 0, overMsg = '', blink = 0, finishTime = 0;
  let steerVis = 0;

  const keys = {};
  const pads = new Map(); // id -> { steer, gas, brake, seen }
  let driverId = null;
  let roomCode = null, hosts = [], port = '', qrImg = null, qrUrl = '';

  function resetRace() {
    buildTrack(); addTraffic();
    position = 0; speed = 0; playerX = 0; lap = 1; lapStart = 0; raceTime = 0;
    timeLeft = START_TIME; shake = 0; toast = ''; countdown = 3; finishTime = 0;
  }

  function setState(s) {
    state = s;
    sendState(true);
  }

  function say(msg, t = 1.6) { toast = msg; toastT = t; }

  // ---------- networking ----------
  let ws = null, wsOk = false;
  function connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(proto + '://' + location.host + '/ws?role=tv');
    ws.onopen = () => { wsOk = true; };
    ws.onclose = () => { wsOk = false; roomCode = null; pads.clear(); driverId = null; if (state !== 'lobby' && state !== 'over') setState('lobby'); setTimeout(connect, 1500); };
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'room') { roomCode = m.code; hosts = m.hosts || []; port = m.port; makeQr(); }
      else if (m.t === 'join') {
        pads.set(m.id, { steer: 0, gas: false, brake: false, seen: performance.now() });
        if (driverId === null || driverId === 'kb') driverId = m.id;
        if (state === 'lobby') setState('ready'); else sendState(true);
      } else if (m.t === 'leave') {
        pads.delete(m.id);
        if (driverId === m.id) driverId = pads.size ? [...pads.keys()][0] : null;
        if (driverId === null && (state === 'ready')) setState('lobby');
      } else if (m.t === 'in') {
        const p = pads.get(m.id); if (p) { p.steer = m.steer; p.gas = m.gas; p.brake = m.brake; p.seen = performance.now(); }
      } else if (m.t === 'start') {
        if (m.id === driverId) startRace();
      }
    };
  }
  let lastSend = 0;
  function sendState(force) {
    const now = performance.now();
    if (!force && now - lastSend < 100) return;
    lastSend = now;
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ t: 'state', s: state, driver: driverId, kmh: Math.round(speed / maxSpeed * 300), lap: Math.min(lap, LAPS), laps: LAPS, time: Math.max(0, Math.ceil(timeLeft)), msg: state === 'over' ? overMsg : '' }));
    }
  }
  function sendEvent(t) { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t })); }

  function padUrl() {
    if (!roomCode) return '';
    let host = location.host;
    if (/^(localhost|127\.|\[::1\])/.test(location.hostname) && hosts.length) host = hosts[0] + ':' + (location.port || port);
    return location.protocol + '//' + host + '/pad?room=' + roomCode;
  }
  function makeQr() {
    const u = padUrl();
    if (!u || u === qrUrl) return;
    qrUrl = u; qrImg = new Image();
    qrImg.onerror = () => { qrImg = null; };
    qrImg.src = 'https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=8&data=' + encodeURIComponent(u);
  }

  function startRace() {
    if (state !== 'ready' && state !== 'over') return;
    resetRace();
    countdown = 3.99;
    setState('countdown');
  }

  addEventListener('keydown', (e) => {
    keys[e.key] = true;
    if (e.key === 'Enter') {
      if (state === 'ready' || state === 'over') startRace();
      else if (state === 'lobby') { driverId = 'kb'; setState('ready'); }
    }
    if (e.key.startsWith('Arrow')) e.preventDefault();
  });
  addEventListener('keyup', (e) => { keys[e.key] = false; });

  function input() {
    const p = driverId !== null ? pads.get(driverId) : null;
    if (p) return { steer: p.steer, gas: p.gas, brake: p.brake };
    return {
      steer: (keys.ArrowRight || keys.d ? 1 : 0) - (keys.ArrowLeft || keys.a ? 1 : 0),
      gas: !!(keys.ArrowUp || keys.w), brake: !!(keys.ArrowDown || keys.s),
    };
  }

  // ---------- update ----------
  function update(dt) {
    blink += dt;
    if (toastT > 0) toastT -= dt;
    if (shake > 0) shake = Math.max(0, shake - dt * 3);

    if (state === 'countdown') {
      countdown -= dt;
      if (countdown <= 0) { setState('race'); say('GO!', 1); }
    }
    if (state === 'lobby' || state === 'ready') { position = (position + dt * maxSpeed * 0.25) % trackLength; if (!segments.length) { buildTrack(); addTraffic(); } }

    const racing = state === 'race';
    if (state === 'over') { speed = Math.max(0, speed + brakeDec * 0.3 * dt); }

    if (racing || state === 'over') {
      const inp = racing ? input() : { steer: 0, gas: false, brake: false };
      const prev = position;
      const playerSeg = segAt(position + playerZ);
      const speedPct = speed / maxSpeed;
      const dx = dt * 2 * speedPct;

      position = (position + dt * speed) % trackLength;
      if (racing && position < prev) onLap();

      playerX += dx * inp.steer * 1.15;
      playerX -= dx * speedPct * playerSeg.curve * centrifugal;
      steerVis = lerp(steerVis, inp.steer, 0.25);

      if (inp.gas) speed += accel * dt;
      else if (inp.brake) speed += brakeDec * dt;
      else speed += coastDec * dt;

      if ((playerX < -1 || playerX > 1) && speed > offLimit) speed += offDec * dt;

      // Roadside objects
      for (const s of playerSeg.sprites) {
        if (Math.abs(playerX - s.offset) < (CAR_W + s.size) * 0.45 && speed > maxSpeed / 6) {
          crash(playerSeg); break;
        }
      }
      // Traffic
      for (const c of cars) {
        if (segAt(c.z) === playerSeg && speed > c.speed && Math.abs(playerX - c.offset) < CAR_W * 0.85) {
          speed = c.speed * (c.speed / speed);
          position = wrapZ(c.z - playerZ);
          shake = 1; sendEvent('crash');
          break;
        }
      }
      playerX = clamp(playerX, -2.2, 2.2);
      speed = clamp(speed, 0, maxSpeed);

      if (racing) {
        raceTime += dt;
        timeLeft -= dt;
        if (timeLeft <= 0) { timeLeft = 0; overMsg = 'TIME UP!'; finishTime = raceTime; setState('over'); }
      }
      skyOff += dt * speedPct * playerSeg.curve * 0.12;
      hillOff += dt * speedPct * playerSeg.curve * 0.24;
    }

    // Traffic keeps moving whenever the world is visible.
    for (const c of cars) c.z = wrapZ(c.z + dt * c.speed * (state === 'race' || state === 'countdown' ? 1 : 0.5));
    sendState(false);
  }

  function crash(seg) {
    speed = maxSpeed / 5;
    position = wrapZ(seg.p1.world.z - playerZ);
    shake = 1; sendEvent('crash');
  }

  function onLap() {
    const t = raceTime - lapStart;
    lastLap = t; if (bestLap === null || t < bestLap) bestLap = t;
    lapStart = raceTime;
    if (lap >= LAPS) {
      finishTime = raceTime;
      overMsg = 'FINISH! ' + fmt(raceTime);
      setState('over');
    } else {
      lap++;
      timeLeft += LAP_BONUS;
      say('LAP ' + lap + '  +' + LAP_BONUS + 's', 2);
    }
  }

  // ---------- render ----------
  function project(p, camX, camY, camZ) {
    p.camera.x = (p.world.x || 0) - camX;
    p.camera.y = (p.world.y || 0) - camY;
    p.camera.z = (p.world.z || 0) - camZ;
    p.screen.scale = camDepth / p.camera.z;
    p.screen.x = Math.round(W / 2 + p.screen.scale * p.camera.x * W / 2);
    p.screen.y = Math.round(H / 2 - p.screen.scale * p.camera.y * H / 2);
    p.screen.w = Math.round(p.screen.scale * roadW * W / 2);
  }
  function poly(x1, y1, x2, y2, x3, y3, x4, y4, c) {
    ctx.fillStyle = c; ctx.beginPath();
    ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
    ctx.closePath(); ctx.fill();
  }
  function drawSegment(x1, y1, w1, x2, y2, w2, fog, c) {
    const r1 = w1 / Math.max(6, 2 * lanes), r2 = w2 / Math.max(6, 2 * lanes);
    const l1 = w1 / Math.max(32, 8 * lanes), l2 = w2 / Math.max(32, 8 * lanes);
    ctx.fillStyle = c.grass; ctx.fillRect(0, y2, W, y1 - y2);
    poly(x1 - w1 - r1, y1, x1 - w1, y1, x2 - w2, y2, x2 - w2 - r2, y2, c.rumble);
    poly(x1 + w1 + r1, y1, x1 + w1, y1, x2 + w2, y2, x2 + w2 + r2, y2, c.rumble);
    poly(x1 - w1, y1, x1 + w1, y1, x2 + w2, y2, x2 - w2, y2, c.road);
    if (c.lane) {
      const lw1 = w1 * 2 / lanes, lw2 = w2 * 2 / lanes;
      let lx1 = x1 - w1, lx2 = x2 - w2;
      for (let i = 1; i < lanes; i++) {
        lx1 += lw1; lx2 += lw2;
        poly(lx1 - l1 / 2, y1, lx1 + l1 / 2, y1, lx2 + l2 / 2, y2, lx2 - l2 / 2, y2, c.lane);
      }
    }
    if (fog < 1) { ctx.globalAlpha = 1 - fog; ctx.fillStyle = FOG; ctx.fillRect(0, y2, W, y1 - y2); ctx.globalAlpha = 1; }
  }

  const stars = Array.from({ length: 50 }, (_, i) => [(i * 97) % W, (i * 53) % (H / 2 - 40), 1 + (i % 3 === 0 ? 1 : 0)]);
  function drawSky() {
    const g = ctx.createLinearGradient(0, 0, 0, H / 2);
    g.addColorStop(0, '#07021a'); g.addColorStop(0.7, '#3b1559'); g.addColorStop(1, '#8a3a7a');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H / 2);
    ctx.fillStyle = '#fff';
    for (const s of stars) ctx.fillRect(((s[0] - skyOff * 40) % W + W) % W, s[1], s[2], s[2]);
    const mx = ((470 - skyOff * 80) % (W + 120) + W + 120) % (W + 120) - 60;
    ctx.fillStyle = '#ffe9a8'; ctx.beginPath(); ctx.arc(mx, 70, 30, 0, 7); ctx.fill();
    ctx.fillStyle = '#e8c97a'; ctx.beginPath(); ctx.arc(mx - 9, 62, 6, 0, 7); ctx.arc(mx + 10, 80, 4, 0, 7); ctx.fill();
    // far hills
    ctx.fillStyle = '#1d0a33';
    ctx.beginPath(); ctx.moveTo(0, H / 2 + 2);
    for (let x = 0; x <= W; x += 8) {
      const o = x + hillOff * 200;
      ctx.lineTo(x, H / 2 - 24 - 14 * Math.sin(o * 0.013) - 8 * Math.sin(o * 0.041) - (Math.sin(o * 0.007) > 0.8 ? 14 : 0));
    }
    ctx.lineTo(W, H / 2 + 2); ctx.fill();
    ctx.fillStyle = FOG; ctx.fillRect(0, H / 2, W, H / 2);
  }

  // sprite painters: (x, baseY, w) with baseY on the ground
  function drawPumpkin(x, y, w) {
    const h = w * 0.8;
    ctx.fillStyle = '#ff7a00'; ctx.beginPath(); ctx.ellipse(x, y - h / 2, w / 2, h / 2, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#2f7d32'; ctx.fillRect(x - w * 0.06, y - h - w * 0.12, w * 0.12, w * 0.18);
    ctx.fillStyle = '#ffe14d';
    ctx.fillRect(x - w * 0.22, y - h * 0.65, w * 0.14, w * 0.14);
    ctx.fillRect(x + w * 0.08, y - h * 0.65, w * 0.14, w * 0.14);
    ctx.fillRect(x - w * 0.2, y - h * 0.3, w * 0.4, w * 0.1);
  }
  function drawTomb(x, y, w) {
    const h = w * 1.2;
    ctx.fillStyle = '#9aa0b0'; ctx.fillRect(x - w / 2, y - h + w / 2, w, h - w / 2);
    ctx.beginPath(); ctx.arc(x, y - h + w / 2, w / 2, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#5b6070'; ctx.fillRect(x - w * 0.05, y - h * 0.8, w * 0.1, w * 0.5); ctx.fillRect(x - w * 0.2, y - h * 0.65, w * 0.4, w * 0.1);
  }
  function drawTree(x, y, w) {
    const h = w * 2.4;
    ctx.fillStyle = '#2a1a12'; ctx.fillRect(x - w * 0.07, y - h, w * 0.14, h);
    ctx.strokeStyle = '#2a1a12'; ctx.lineWidth = Math.max(1, w * 0.06);
    ctx.beginPath();
    ctx.moveTo(x, y - h * 0.6); ctx.lineTo(x - w * 0.4, y - h * 0.85);
    ctx.moveTo(x, y - h * 0.7); ctx.lineTo(x + w * 0.45, y - h * 0.95);
    ctx.moveTo(x, y - h * 0.45); ctx.lineTo(x + w * 0.3, y - h * 0.62);
    ctx.moveTo(x - w * 0.4, y - h * 0.85); ctx.lineTo(x - w * 0.5, y - h * 1.0);
    ctx.stroke();
  }
  function drawLamp(x, y, w) {
    const h = w * 3.4;
    ctx.fillStyle = '#222'; ctx.fillRect(x - w * 0.05, y - h, w * 0.1, h);
    ctx.globalAlpha = 0.35; ctx.fillStyle = '#9dff6a'; ctx.beginPath(); ctx.arc(x, y - h, w * 0.5, 0, 7); ctx.fill();
    ctx.globalAlpha = 1; ctx.fillStyle = '#c8ff9a'; ctx.beginPath(); ctx.arc(x, y - h, w * 0.18, 0, 7); ctx.fill();
  }
  const PAINT = { pumpkin: drawPumpkin, tomb: drawTomb, tree: drawTree, lamp: drawLamp };

  function drawCarBack(x, y, w, color, tilt) {
    const h = w * 0.52;
    ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.fillRect(x - w * 0.5, y - h * 0.06, w, h * 0.12);
    ctx.fillStyle = '#111'; ctx.fillRect(x - w * 0.5, y - h * 0.35, w * 0.16, h * 0.4); ctx.fillRect(x + w * 0.34, y - h * 0.35, w * 0.16, h * 0.4);
    ctx.fillStyle = color; ctx.fillRect(x - w * 0.46 + tilt, y - h * 0.62, w * 0.92, h * 0.48);
    ctx.fillStyle = shade(color); ctx.fillRect(x - w * 0.3 + tilt, y - h * 1.0, w * 0.6, h * 0.42);
    ctx.fillStyle = '#10142a'; ctx.fillRect(x - w * 0.24 + tilt, y - h * 0.94, w * 0.48, h * 0.28);
    ctx.fillStyle = '#ff2a2a'; ctx.fillRect(x - w * 0.42 + tilt, y - h * 0.55, w * 0.2, h * 0.14); ctx.fillRect(x + w * 0.22 + tilt, y - h * 0.55, w * 0.2, h * 0.14);
  }
  const shadeCache = {};
  function shade(hex) {
    if (shadeCache[hex]) return shadeCache[hex];
    const n = parseInt(hex.slice(1), 16);
    const f = (v) => Math.max(0, Math.round(v * 0.72)).toString(16).padStart(2, '0');
    return (shadeCache[hex] = '#' + f(n >> 16) + f((n >> 8) & 255) + f(n & 255));
  }

  function render() {
    const base = segAt(position);
    const basePct = (position % segLen) / segLen;
    const playerSeg = segAt(position + playerZ);
    const playerPct = ((position + playerZ) % segLen) / segLen;
    const playerY = lerp(playerSeg.p1.world.y, playerSeg.p2.world.y, playerPct);

    ctx.save();
    if (shake > 0) ctx.translate((Math.random() - 0.5) * 8 * shake, (Math.random() - 0.5) * 6 * shake);
    drawSky();

    let maxY = H, x = 0, dx = -(base.curve * basePct);
    const carsBySeg = new Map();
    for (const c of cars) { const i = Math.floor(c.z / segLen) % segments.length; (carsBySeg.get(i) || carsBySeg.set(i, []).get(i)).push(c); }

    for (let n = 0; n < drawDist; n++) {
      const seg = segments[(base.index + n) % segments.length];
      seg.looped = seg.index < base.index;
      seg.fog = fogAt(n / drawDist);
      seg.clip = maxY;
      const camZ = position - (seg.looped ? trackLength : 0);
      project(seg.p1, playerX * roadW - x, playerY + camH, camZ);
      project(seg.p2, playerX * roadW - x - dx, playerY + camH, camZ);
      x += dx; dx += seg.curve;
      if (seg.p1.camera.z <= camDepth || seg.p2.screen.y >= seg.p1.screen.y || seg.p2.screen.y >= maxY) continue;
      drawSegment(seg.p1.screen.x, seg.p1.screen.y, seg.p1.screen.w, seg.p2.screen.x, seg.p2.screen.y, seg.p2.screen.w, seg.fog, seg.color);
      maxY = seg.p1.screen.y;
    }

    for (let n = drawDist - 1; n > 0; n--) {
      const seg = segments[(base.index + n) % segments.length];
      if (seg.p1.camera.z <= camDepth) continue;
      const fogA = 1 - seg.fog;
      for (const s of seg.sprites) {
        const sc = seg.p1.screen.scale;
        const sx = seg.p1.screen.x + sc * s.offset * roadW * W / 2;
        const sy = seg.p1.screen.y;
        const sw = sc * s.size * roadW * W / 2;
        paintClipped(PAINT[s.kind], sx, sy, sw, seg.clip, fogA);
      }
      const cl = carsBySeg.get(seg.index);
      if (cl) for (const c of cl) {
        const pct = (c.z % segLen) / segLen;
        const sc = lerp(seg.p1.screen.scale, seg.p2.screen.scale, pct);
        const sx = lerp(seg.p1.screen.x, seg.p2.screen.x, pct) + sc * c.offset * roadW * W / 2;
        const sy = lerp(seg.p1.screen.y, seg.p2.screen.y, pct);
        const sw = sc * CAR_W * roadW * W / 2;
        paintClipped((x2, y2, w2) => drawCarBack(x2, y2, w2, c.color, 0), sx, sy, sw, seg.clip, fogA);
      }
    }

    // player car
    if (state !== 'lobby' && state !== 'ready') {
      const bounce = speed > 0 ? (Math.random() - 0.5) * 2 * (speed / maxSpeed) : 0;
      const pw = CAR_W * roadW * (camDepth / playerZ) * W / 2;
      drawCarBack(W / 2, H - 6 + bounce, pw, '#ff3b30', steerVis * pw * 0.06);
    }
    ctx.restore();
    drawHud();
  }

  function paintClipped(fn, x, y, w, clipY, fogA) {
    if (w < 1.5 || x < -w * 4 || x > W + w * 4) return;
    ctx.save();
    if (y > clipY) { ctx.beginPath(); ctx.rect(0, 0, W, clipY); ctx.clip(); }
    fn(x, y, w);
    if (fogA > 0.02) { ctx.globalAlpha = fogA * 0.7; ctx.fillStyle = FOG; ctx.fillRect(x - w * 2, y - w * 4, w * 4, w * 4); ctx.globalAlpha = 1; }
    ctx.restore();
  }

  // ---------- HUD / screens ----------
  const FONT = (px) => 'bold ' + px + 'px "Courier New", monospace';
  function text(s, x, y, px, color, align = 'left', glow = '#000') {
    ctx.font = FONT(px); ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = glow; ctx.fillText(s, x + 2, y + 2);
    ctx.fillStyle = color; ctx.fillText(s, x, y);
  }
  const fmt = (t) => { const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(2); };

  function panel(alpha = 0.6) { ctx.fillStyle = 'rgba(8,2,20,' + alpha + ')'; ctx.fillRect(0, 0, W, H); }

  function drawHud() {
    if (state === 'lobby' || state === 'ready') return drawLobby();
    text('TIME', 16, 24, 16, '#ffd54a');
    text(String(Math.ceil(timeLeft)).padStart(2, '0'), 16, 52, 30, timeLeft < 10 && Math.floor(blink * 4) % 2 ? '#ff4040' : '#ffffff');
    text('LAP ' + Math.min(lap, LAPS) + '/' + LAPS, W / 2, 24, 18, '#ffd54a', 'center');
    text(fmt(raceTime), W / 2, 46, 16, '#ffffff', 'center');
    if (bestLap !== null) text('BEST ' + fmt(bestLap), W / 2, 64, 12, '#9dff6a', 'center');
    text('SPEED', W - 16, 24, 16, '#ffd54a', 'right');
    text(String(Math.round(speed / maxSpeed * 300)).padStart(3, ' '), W - 16, 52, 30, '#ffffff', 'right');
    text('KM/H', W - 16, 68, 12, '#ffd54a', 'right');
    if (toastT > 0) text(toast, W / 2, 130, 34, '#ff7a00', 'center');
    if (state === 'countdown') text(String(Math.max(1, Math.ceil(countdown))), W / 2, 190, 90, '#ff7a00', 'center');
    if (state === 'over') {
      panel(0.55);
      text(overMsg, W / 2, 150, 40, overMsg === 'TIME UP!' ? '#ff4040' : '#9dff6a', 'center');
      if (bestLap !== null) text('BEST LAP ' + fmt(bestLap), W / 2, 185, 18, '#ffffff', 'center');
      if (Math.floor(blink * 2) % 2) text(driverId === 'kb' || !pads.size ? 'PRESS ENTER TO RACE AGAIN' : 'PRESS START ON YOUR PHONE', W / 2, 235, 18, '#ffd54a', 'center');
    }
  }

  function drawLobby() {
    panel(0.62);
    text('PHANTOM RUSH', W / 2, 62, 46, '#ff7a00', 'center', '#5a1a7a');
    text('THE ARCADE CABINET IS DEAD. YOUR PHONE IS THE WHEEL.', W / 2, 86, 11, '#c9a8ff', 'center');
    if (state === 'lobby') {
      const url = padUrl();
      if (qrImg && qrImg.complete && qrImg.naturalWidth) {
        ctx.fillStyle = '#fff'; ctx.fillRect(W / 2 - 238, 108, 236, 236);
        ctx.imageSmoothingEnabled = false; ctx.drawImage(qrImg, W / 2 - 234, 112, 228, 228);
      } else if (!wsOk) {
        text('CONNECTING TO SERVER...', W / 2 - 120, 210, 14, '#ffffff', 'center');
      }
      text('1. SCAN THE QR CODE', W / 2 + 14, 135, 16, '#ffffff');
      text('   OR OPEN ON YOUR PHONE:', W / 2 + 14, 158, 12, '#c9a8ff');
      wrapUrl(url, W / 2 + 14, 176, 11);
      text('2. ROOM CODE', W / 2 + 14, 240, 16, '#ffffff');
      text(roomCode || '....', W / 2 + 14, 288, 52, '#ffd54a', 'left');
      text('3. TILT TO STEER!', W / 2 + 14, 326, 16, '#ffffff');
      text('(keyboard test: press ENTER, then arrow keys)', W / 2 + 14, 346, 10, '#8a74b8');
    } else {
      text('PHONE LINKED!', W / 2, 150, 34, '#9dff6a', 'center');
      text('HOLD YOUR PHONE LIKE A STEERING WHEEL', W / 2, 190, 16, '#ffffff', 'center');
      text('RIGHT THUMB = GAS    LEFT THUMB = BRAKE', W / 2, 214, 14, '#c9a8ff', 'center');
      if (Math.floor(blink * 2) % 2) text('PRESS START ON YOUR PHONE', W / 2, 270, 22, '#ffd54a', 'center');
    }
  }
  function wrapUrl(u, x, y, px) {
    ctx.font = FONT(px);
    const per = 30; // chars per line
    for (let i = 0, row = 0; i < u.length; i += per, row++) text(u.slice(i, i + per), x, y + row * (px + 4), px, '#ffd54a');
  }

  // ---------- main loop ----------
  resetRace();
  setState('lobby');
  connect();
  let last = performance.now();
  function frame(now) {
    const dt = clamp((now - last) / 1000, 0, 0.05); last = now;
    update(dt);
    render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  window.__phantom = { get state() { return state; }, pads, keys, startRace };
})();
