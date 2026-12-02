# Design

```
phone (pad.html/pad.js) --ws /ws?role=pad&room=CODE--> server.js relay --> TV (tv.html/game.js)
phone <---- state/crash broadcast ------------------- server.js relay <-- TV
```

- **Relay** (`server.js`): static files plus WebSocket rooms. TV creates the room; pads join by code. Pad messages are validated and tagged with the pad id before forwarding to the TV. TV messages are broadcast to all pads.
- **Game** (`public/game.js`): segment-projection pseudo-3D road, procedural track with hills and curves, 50 traffic cars, Halloween scenery. States: lobby, ready, countdown, race, over.
- **Controller** (`public/pad.js`): reads `devicemotion`, computes roll from the gravity vector in the screen plane, sends `{steer,gas,brake}` at 30 Hz.
- First phone to join is the driver. Later phones are spectators.
