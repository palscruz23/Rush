# Phantom Rush

Kiroween 2026, **Resurrection** category. The arcade racing cabinet is dead. Your phone is the steering wheel and any smart TV browser is the screen.

## Run
```
npm start        # http://localhost:3000, no dependencies to install
npm test         # relay end-to-end test
```
1. Open the server URL in the TV's browser. It shows a QR code and a 4-letter room code.
2. Scan the QR code with your phone (or open `/pad` and type the code). Tap DRIVE.
3. Hold the phone sideways like a wheel. Right thumb is gas, left thumb is brake. Press START.

Keyboard test mode on the TV page: press Enter, then use the arrow keys.

## HTTPS is required for tilt
Phone browsers only expose motion sensors on HTTPS pages. Locally, use a tunnel (for example `cloudflared tunnel --url http://localhost:3000`) or deploy to any Node host. On plain HTTP the controller falls back to touch steering. The server works behind a TLS proxy (the pages switch to `wss://` automatically).

## Layout
- `server.js`: static server and WebSocket relay
- `public/tv.html`, `public/game.js`: the game on the TV
- `public/pad.html`, `public/pad.js`: the phone controller
- `.kiro/`: steering and spec used to build this with Kiro
