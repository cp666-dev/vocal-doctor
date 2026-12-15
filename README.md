# Vocal Doctor

Prototype LUNA Add On. Drop in a vocal, it tells you what's wrong with it, and each problem
gets one switch that fixes it with a UA plug-in. Runs in LUNA (a window) and on the LUNA
wasm engine in a browser.

## How it works

1. **Listen.** The page decodes the dropped file and measures it itself (`analysis.js`):
   noise floor in the gaps, level spread, band balance, sibilant moments, phrase decay. This
   is the raw file, not the processed sound.
2. **Diagnose.** `logic.js` turns the measurements into symptom cards, worst first.
3. **Treat.** The vocal goes on a new track with the whole chain inserted once, every slot
   bypassed. A card's switch sets its plug-in's parameters and puts it IN.
4. **Compare.** Hold the button (or `C`) to bypass every active treatment. The fader lifts
   the untreated sound by however much louder the treatment measured on the track meter, so
   the comparison isn't won on loudness.

| Symptom | Treatment |
|---|---|
| Background noise | Gate |
| Muddy or boomy | LUNA Channel EQ |
| Uneven level | Precision EQ/Compressor 2 |
| Harsh S's (marked on the waveform, click to hear) | Precision De-Esser 2 |
| Thin | Precision Enhancer Hz 2 |
| Dull | Precision Enhancer kHz 2 |
| Possibly too dry (a guess) | LUNA Channel Reverb |
| Demo loudness (Pro) | Precision Maximizer 2 |

Luna Channel is the track's own strip; its fader does the level matching.

## Free and Pro

Free treats 3 problems at a time. Pro comes with Spark (Universal Audio's plug-in
subscription); "Get Spark Monthly" opens the Store cart through the partner's Impact link,
with `subId1` set to this Add On's id (verified end to end in Impact, see logic.js `SPARK`).

- **In LUNA:** Free uses LUNA Channel's modules. Pro runs every treatment through the Spark
  plug-ins LUNA reports as licensed (SSL E, Neve 1073, LA-2A, VOXBOX, Pultec, A-Type, Pure
  Plate), all at once.
- **On the web:** Spark plug-ins don't run on the wasm engine yet, so Pro is every treatment
  at once with the standard plug-ins, plus Demo loudness, Fine-tune and prescriptions. The web
  can't check a Spark licence, so "I have Spark" is taken on trust and remembered in that
  browser (`com.cp.vocal_doctor.web_pro`). Replace it with a real check (UA sign-in) before
  relying on it for revenue.

## Files

| File | Purpose |
|---|---|
| `manifest.json` | `"targets": ["window", "wasm"]`: wasm added by hand (`ua-builder new` can't). |
| `analysis.js` | FFT and measurements, plain JS. Tested with generated signals. |
| `logic.js` | Symptoms, the chain (with rack progress), parameter matching, plans, level match. Tested on `Luna.MockEngine`. |
| `tokens.css`, `inkwell.css`, `inkwell-geometry.js` | The Inkwell design system as delivered (unchanged). |
| `inkwell-states.css` | Styles for the screens `inkwell.css` doesn't cover, measured from the design file. |
| `inkwell-drawings.js` | The eight symptom drawings, generated from data. |
| `inkwell-motion.js` | All animation (IMPLEMENTATION.md §8). |
| `main.js` | State machine, rendering and engine plumbing. |
| `fonts/`, `audio/test-singer.wav` | Bundled fonts; the synthetic "borrow our test singer" take. |
| `tests/` | Vitest, no LUNA needed. |

```sh
nvm use 22
npm install
npm test
npx ua-builder serve      # http://localhost:8790/ against LUNA on this Mac
npx ua-builder install    # link into LUNA's Add Ons folder (Add Ons > Windows)
```

Add `?debug=1` to the page URL to list every plug-in's real parameter names and values, and
the raw measurements.

## On the web (Universe sites)

Universe hosts the raw Add On folder from the latest GitHub release at
`/sites/com.cp.vocal_doctor/`, without the meta tags `eject-wasm` adds. So the page picks the
engine itself (`engineChoice` / `latestEngineUrl` in logic.js): served over https from a real
host, with no `?port=`, `?engine=` or luna-engine meta tag, it reads
`/apps/luna/wasm/latest.json` from the same origin and boots that engine 1 (falling back to
`WASM_FALLBACK`, the newest one tested). Anywhere else (inside LUNA, localhost, an eject) it
calls `Luna.connect()` as before.

To ship: bump `version` in manifest.json, `npx ua-builder pack`, and attach the .lunaaddon to a
new GitHub release. Universe deploys from the latest release.

Needs desktop Chrome (Safari has a known storage problem). No microphone: files only.

## Not verified yet

- **Plug-in parameter names** are now the real ones the wasm engine reports (`?debug=1`
  lists them). The amounts they're set to are first guesses: tune them by ear.
- **Meter scale.** Level matching assumes `meter.max` is linear amplitude.
- **Thresholds.** Severity thresholds are first guesses; tune on real vocals.
- **Audio rights.** A public page needs a demo vocal cleared for public use.
