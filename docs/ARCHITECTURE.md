# Architecture

SignalPad is an Electron app with three processes, following Presage's recommended setup for
`@smartspectra/node-sdk`:

| Process | File | Role |
| --- | --- | --- |
| Main | `src/main/main.js` | Window, SDK IPC binding (`bindSmartSpectraIpc`), API key from `.env`, settings file, optional Windows key output (`src/main/keys-win.js`) |
| Preload | `src/preload/preload.js` | Context-isolated, sandboxed bridge (`window.signalpad`) |
| Renderer | `src/renderer/app.js` | SDK client, gesture pipeline, UI, games |

## Gesture pipeline (`src/engine`)

```text
SmartSpectra metrics (protobuf)
  └─ MetricsAdapter          decodes packets, de-duplicates samples, keeps order
      └─ landmarks.js        478 face landmarks → scale-free geometry
                             (eye openness L/R, brow height, mouth opening, roll, yaw)
          + EXPRESSIONS      HAPPY score (smile), TALKING flag, BLINKING flag
              └─ Calibration personal neutral + per-movement peak → strength 0…1
                  └─ GestureDetector
                        hold time (debounce), enter/exit thresholds (hysteresis),
                        cooldowns, talking suppression, face-lost release (400 ms)
                      └─ mapper  gesture → key / mouse / app action (hold or tap)
                          └─ game input, or OS keys (opt-in, Windows)
```

### Why these choices
- **Personal scale.** People move differently. Calibration stores the median of the neutral
  face and the peak of each movement; strength is measured between the two, so a small but
  deliberate movement can count as full. Movements that are too small or go the wrong way are
  flagged and keep a safe default.
- **Head turn instead of tilt.** Steering started as a head tilt; after testing, a short head
  *turn* (yaw) proved far less tiring for the neck. Tilt gestures still exist but are off by default.
- **One-second eye closure.** Normal blinks (~200 ms) and glancing down (eyes almost closed for
  ~800 ms) used to pause the game. Pause now needs `minHoldMs: 1000`.
- **No stuck keys.** If frames stop for 400 ms (face lost, camera closed), every held key is
  released.

## Replay mode

`src/engine/session.js` records and replays *feature frames* (numbers only) with their original
timing. "Try a recorded session" drives the exact same detector and games without a camera or
API key. `samples/synthetic-session.json` is a synthetic stream, not a real person.

## Privacy by design in code
- The camera preview blur (`src/renderer/blur-preview.js`, `blur-geometry.js`) uses the SDK face
  landmarks to keep only the head and shoulders sharp.
- `enableTelemetry` comes from an unchecked consent checkbox (off by default).
- The Electron permission handler grants camera access only to the app's own local page.
- Only whitelisted actions reach the OS (`parseAction` in `src/engine/mapper.js`).
