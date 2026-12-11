# SignalPad: play with your face

![SignalPad: your face is the controller](docs/images/cover-v2.png)

SignalPad is a hands-free game controller for the desktop. An ordinary webcam and the
[Presage SmartSpectra SDK](https://smartspectra.presagetech.com/) turn small face movements into
key presses and mouse clicks:

| Movement | Default action |
| --- | --- |
| Raise your eyebrows | Jump (`Space`) |
| Turn your head a little to the left / right | Steer (`←` / `→`, held) |
| Smile | Shield (`S`) |
| Close your eyes for **one second** | Pause / resume |

Each person calibrates to the movements that are comfortable for them, so even a small
movement can count as a full one.

Built for the **DEV × Presage SmartSpectra SDK Challenge: Round Two** (`#presagechallenge`).

## Demo video

[![Watch the SignalPad demo on YouTube](docs/images/video-thumbnail.jpg)](https://youtu.be/CYwMTInhOqk)

▶️ **[Watch on YouTube](https://youtu.be/CYwMTInhOqk)** (5 min, English). The shield and pause
demonstrations use simulated input in the original app; the other gameplay is recorded with a
live camera. More in [docs/DOCUMENTARY.md](docs/DOCUMENTARY.md).

- 📝 **DEV post:** _add the submission link here_

---

## Contents

- [Demo video](#demo-video)
- [What it does](#what-it-does)
- [How it uses SmartSpectra](#how-it-uses-smartspectra)
- [Screenshots](#screenshots)
- [Setup](#setup)
- [Usage](#usage)
- [Consent and data handling](#consent-and-data-handling)
- [Tests](#tests)
- [Project structure](#project-structure)
- [Known limits](#known-limits)
- [License](#license)

## What it does

- **Personal calibration.** Measures your neutral face, then how far each movement goes for
  you. Strength is measured on your own scale.
- **Live meters.** One bar per movement, with the trigger line visible, so you can see exactly
  what the camera reads and when a movement becomes a command.
- **Remappable controls.** Any movement → any key, left/right click, or pause. *Hold* mode for
  steering, *Tap* mode for jumps and clicks.
- **Two built-in games.** *Lantern Run*, a three-lane river runner (turn, eyebrows, smile), and
  *Night Hop*, a side-view runner that needs **one movement only**: raise your eyebrows to jump.
- **Plays other games (Windows).** "Send keys to other apps" presses real keys in whatever
  window has focus. Off by default.
- **Replay without a camera.** A recorded feature stream drives the same pipeline, so the app
  can be tried without a webcam or an API key.
- **English and Brazilian Portuguese** interface.

## How it uses SmartSpectra

| SDK signal | Used for |
| --- | --- |
| `FACE_LANDMARKS` (478 points) | Eye openness, eyebrow height, mouth opening, head tilt and turn, computed scale-free |
| `EXPRESSIONS` (HAPPY score) | Smile gesture |
| `TALKING` | The mouth gesture is ignored while you talk |
| `BLINKING` | Shown alongside SignalPad's eye measure; long-blink logic uses landmarks so normal blinks are ignored |
| `validationStatus` | Plain-language hints: "a little closer", "too dark", "face the screen" |

```text
SDK metrics (protobuf) → MetricsAdapter → geometry features → GestureDetector → mapper → game / OS keys
                                                    ↑
                                         Calibration (personal)
```

The detector debounces (a movement must be held briefly), uses hysteresis (separate press and
release thresholds, so keys don't chatter), has per-gesture cooldowns, and **releases every
held key when the face is lost**, so no key stays stuck. Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Screenshots

| Consent first | Live meters + Lantern Run |
| --- | --- |
| ![Consent screen](docs/images/consent.jpg) | ![Lantern Run with the shield active](docs/images/lantern-run-shield.jpg) |

| Send keys to other apps | Privacy tab |
| --- | --- |
| ![Controls tab](docs/images/controls-send-keys.jpg) | ![Privacy tab](docs/images/privacy-tab.jpg) |

> These screenshots come from the app's **recorded-session mode** (no camera): the pill at the top
> reads "Replay: synthetic demo (not a real person)".

## Setup

**Requirements:** Windows 10/11 x64 (macOS Apple Silicon and Linux x64 work, without key output
to other apps), Node.js 20+, a webcam, and a SmartSpectra API key from
[physiology.presagetech.com](https://physiology.presagetech.com).

```bash
git clone https://github.com/jamesrmoro/signalpad.git
cd signalpad
npm install              # downloads the SDK runtimes (a few hundred MB)
cp .env.example .env     # Windows: copy .env.example .env
# open .env and paste your key after SMARTSPECTRA_API_KEY=
npm start
```

No key? Click **Try a recorded session (no camera)** on the first screen.

> ⚠️ Never commit your `.env`. It is listed in `.gitignore`.

## Usage

1. Read the consent screen and press **I agree — start the camera**.
2. Press **Calibrate** and follow the prompts (relax, close your eyes, raise your eyebrows,
   smile, turn a little to each side).
3. Pick **Lantern Run** or **Night Hop** and play.
4. Optional: in **Controls**, turn on **Send keys to other apps** to play another game on Windows.
   Turn it off when you are done.

**Tips:** light in front of your face (not behind you), camera at eye level, face the screen.

Other commands:

```bash
npm test                 # engine tests (no camera needed)
npm run probe            # 25 s headless SDK check: data rate, lag, readiness hints
npm run synthetic-session
```

## Consent and data handling

- **Camera:** off until you press *Start*, off again on *Stop* or when the app closes. Electron
  only grants camera permission to SignalPad's own local page.
- **Your room:** the camera preview blurs everything around you (on by default), using the SDK's
  face landmarks to keep only your head and shoulders sharp. The SDK still receives the original
  frames, so measurement is unaffected.
- **Video:** SignalPad never saves or sends video. Frames go to the SmartSpectra SDK running in
  this app.
- **Stored by SignalPad:** gesture settings and calibration numbers in
  `%APPDATA%/signalpad/signalpad.json`. *Privacy → Delete my settings* removes it.
- **Recordings:** off by default. When on, only the computed feature numbers (eye openness, brow
  height, head angle, smile score…) are saved, to a file you pick. No images, no landmark
  coordinates, no vitals.
- **SDK network use:** the SDK authenticates the API key with Presage. SDK telemetry (session
  summaries and device-readiness reports, never video or vitals) is **off by default**
  (`enableTelemetry: false`) and can be turned on in the consent screen. Presage notes that
  telemetry is not anonymous: it can be linked to the API key account. See
  [SDK Telemetry & Privacy](https://smartspectra.presagetech.com/docs/telemetry-and-privacy/).
- **No AI services.** SignalPad does not call LLM insights or any other AI service.
- **No health claims.** SignalPad reads movements, not health. It is not a medical device and
  does not diagnose anything.
- **No covert use.** It only works while its window is open and shows a camera preview.

## Tests

```bash
npm test
```

38 tests cover the engine: blink vs. one-second closure, glancing down, hysteresis, cooldowns,
calibration, head-turn steering, distance invariance, released keys when the face is lost, and
decoding a real SDK protobuf packet. Examples:

```text
ok - a normal 200 ms blink does not trigger the long-blink gesture
ok - a 1.3 s eye closure fires once, then releases when the eyes open
ok - eyes almost closed for 800 ms (glancing down) does not pause
ok - default steering is a short head turn; tilting does nothing by default
ok - losing the face releases held keys so nothing stays stuck
# tests 38 · pass 38 · fail 0
```

## Project structure

```text
src/
  engine/      gesture pipeline: metrics adapter, landmarks, calibration, detector, mapper, sessions
  renderer/    UI, games (Lantern Run, Night Hop), camera preview blur, i18n (EN / PT-BR)
  main/        Electron main process, Windows key output (opt-in)
  preload/     context-isolated bridge
test/          engine tests (node --test)
scripts/       build, SDK probe, synthetic session generator
samples/       synthetic replay session (not a real person)
assets/        app icon, game art, screens
docs/          architecture, documentary notes, images
```

## Known limits

- Needs reasonable, even light on the face; strong backlight hurts tracking.
- On Windows the SDK cannot pick the "front" camera by facing; SignalPad uses the default camera.
- Key output to other apps is Windows-only for now. Some games with anti-cheat ignore synthetic input.
- The SDK is a native desktop runtime, so SignalPad cannot run as a web page yet.
- Not yet evaluated with users with motor disabilities; accessibility use needs testing with
  different people.

## License

MIT for SignalPad's code, see [LICENSE](LICENSE). The SmartSpectra SDK is licensed separately by
Presage Technologies. Made by **James Moro** ([Sprint Codes](https://github.com/jamesrmoro)), Brazil.
