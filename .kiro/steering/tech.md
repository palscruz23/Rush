# Phantom Rush: tech steering

- Zero npm dependencies. Node 18+ `http` and `crypto` only, plus a small hand-written RFC 6455 WebSocket relay in `server.js`.
- Frontend is plain JS and Canvas 2D. No build step.
- The relay whitelists and sanitises every phone message before it reaches the TV (`in`, `start` only; steer clamped to -1..1).
- Tilt sensors need a secure context. Production must be served over HTTPS (wss for sockets). Always keep a touch-steering fallback.
- Steering maths: signed rotation of the gravity vector in the screen plane, relative to a calibrated pose. It is independent of screen orientation and of the iOS/Android sign difference. Do not switch to DeviceOrientation alpha/beta/gamma.
- Run `npm test` after any relay change.
