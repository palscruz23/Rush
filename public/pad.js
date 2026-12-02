'use strict';
// Phone controller: tilt-to-steer using the accelerometer's gravity vector.
// Steering = signed rotation of the gravity vector in the screen plane relative to a
// calibrated "straight" pose. This is independent of screen orientation and of the
// sign convention differences between iOS and Android.
(() => {
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const codeIn = $('code');
  codeIn.value = (params.get('room') || '').toUpperCase().slice(0, 4);
  if (!window.isSecureContext) {
    $('secure').textContent = 'Heads up: tilt sensors need HTTPS. On plain HTTP you can still drive with the touch buttons.';
  }

  let ws = null, room = '', myId = null, wantOpen = false;
  let steer = 0, gas = false, brake = false, touchLeft = false, touchRight = false;
  let touchMode = false, zero = null, needZero = true, gotMotion = false, rawSteer = 0;
  let tvState = { s: 'lobby', driver: null, kmh: 0 };

  const DEADZONE = 3 * Math.PI / 180;
  const FULL_LOCK = 40 * Math.PI / 180;

  // ----- motion -----
  async function enableMotion() {
    try {
      if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
        const r = await DeviceMotionEvent.requestPermission();
        if (r !== 'granted') return false;
      }
    } catch { return false; }
    addEventListener('devicemotion', onMotion);
    return true;
  }
  function wrap(a) { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; }
  function onMotion(e) {
    const g = e.accelerationIncludingGravity;
    if (!g || g.x == null || g.y == null) return;
    if (Math.hypot(g.x, g.y) < 3) return; // phone lying flat: no usable roll
    gotMotion = true;
    const ang = Math.atan2(g.y, g.x);
    if (needZero || zero === null) { zero = ang; needZero = false; }
    let d = wrap(ang - zero);
    d = Math.abs(d) < DEADZONE ? 0 : d - Math.sign(d) * DEADZONE;
    rawSteer = Math.max(-1, Math.min(1, d / (FULL_LOCK - DEADZONE)));
    steer = steer * 0.6 + rawSteer * 0.4;
  }

  // ----- network -----
  function connect() {
    wantOpen = true;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(proto + '://' + location.host + '/ws?role=pad&room=' + encodeURIComponent(room));
    ws.onopen = () => { $('info').textContent = 'Linked to TV'; };
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'hello') myId = m.id;
      else if (m.t === 'state') { tvState = m; render(); }
      else if (m.t === 'crash') { if (navigator.vibrate) navigator.vibrate(180); }
      else if (m.t === 'err') { wantOpen = false; showJoin(m.msg); }
      else if (m.t === 'tvgone') { wantOpen = false; showJoin('TV disconnected. Enter the new code.'); }
    };
    ws.onclose = () => { if (wantOpen) { $('info').textContent = 'Reconnecting...'; setTimeout(connect, 1000); } };
  }
  function showJoin(msg) {
    $('drive').classList.remove('on'); $('join').classList.add('on'); $('err').textContent = msg || '';
  }

  // ----- UI -----
  function render() {
    const s = tvState.s;
    const isDriver = tvState.driver === myId || tvState.driver == null;
    $('spec').style.display = isDriver ? 'none' : 'flex';
    $('kmh').firstChild.nodeValue = (tvState.kmh || 0) + ' ';
    const startBtn = $('start');
    startBtn.style.display = (s === 'ready' || s === 'over') && isDriver ? '' : 'none';
    startBtn.textContent = s === 'over' ? 'RACE AGAIN' : 'START';
    $('info').textContent =
      s === 'lobby' ? 'Waiting for TV...' :
      s === 'ready' ? 'Hold like a wheel, then START' :
      s === 'countdown' ? 'Get ready!' :
      s === 'race' ? 'LAP ' + tvState.lap + '/' + tvState.laps + '   TIME ' + tvState.time :
      (tvState.msg || 'Race over');
  }
  function applyMode() {
    $('left').style.display = $('right').style.display = touchMode ? '' : 'none';
    $('brake').style.flex = touchMode ? '.6' : '1';
    $('mode').textContent = touchMode ? 'TILT' : 'TOUCH';
  }

  function hold(el, set) {
    const on = (e) => { e.preventDefault(); set(true); el.classList.add('down'); };
    const off = (e) => { e.preventDefault(); set(false); el.classList.remove('down'); };
    el.addEventListener('pointerdown', on);
    el.addEventListener('pointerup', off);
    el.addEventListener('pointercancel', off);
    el.addEventListener('pointerleave', off);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  hold($('gas'), (v) => { gas = v; });
  hold($('brake'), (v) => { brake = v; });
  hold($('left'), (v) => { touchLeft = v; });
  hold($('right'), (v) => { touchRight = v; });

  $('recenter').addEventListener('click', () => { needZero = true; });
  $('mode').addEventListener('click', () => { touchMode = !touchMode; applyMode(); });
  $('start').addEventListener('click', () => {
    needZero = true; // calibrate to the pose the player is holding right now
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'start' }));
  });

  $('go').addEventListener('click', async () => {
    room = codeIn.value.trim().toUpperCase();
    if (room.length !== 4) { $('err').textContent = 'Enter the 4-letter code shown on the TV.'; return; }
    $('err').textContent = '';
    const ok = await enableMotion(); // must run inside the tap for iOS permission
    touchMode = !ok;
    applyMode();
    try { if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen(); } catch {}
    try { if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape'); } catch {}
    try { if (navigator.wakeLock) await navigator.wakeLock.request('screen'); } catch {}
    $('join').classList.remove('on'); $('drive').classList.add('on');
    needZero = true;
    connect();
    // If no sensor data shows up, fall back to touch steering.
    setTimeout(() => { if (!gotMotion && !touchMode) { touchMode = true; applyMode(); } }, 2000);
  });

  // ----- send loop -----
  setInterval(() => {
    if (!ws || ws.readyState !== 1) return;
    let s = steer;
    if (touchMode) s = (touchRight ? 1 : 0) - (touchLeft ? 1 : 0);
    ws.send(JSON.stringify({ t: 'in', steer: Math.round(s * 100) / 100, gas, brake }));
    $('wheel').style.transform = 'rotate(' + Math.round(s * 90) + 'deg)';
  }, 33);
})();
