# NavCore Navigation POC

> **Official primary example** for NavCore SDK **2.1.0** — Expo / React Native application demonstrating a complete turn-by-turn navigation pipeline with MapLibre and Valhalla routing.
>
> [Version française (README.fr.md)](./README.fr.md)

This directory is the official POC integration inside `ingissa-navcore-examples`. It is a **living reference app maintained alongside the SDK**, not a static demo.

---

## What This POC Demonstrates

| Feature | Details |
|---|---|
| **End-to-end navigation** | Valhalla → NavCore → MapLibre rendering |
| **Live deviation from current position** | `"Simulate deviation here"` button — without resetting the route |
| **OFF_ROUTE confirmation** | NavCore FSM: 2-second window driven by GPS timestamps |
| **Valhalla rerouting** | Recalculates from the exact off-corridor position to the original destination |
| **Corridor visualization** | Route, corridor, raw GPS trace, snapped trace, simulated deviation trajectory |
| **Diagnostic HUD** | 10 real-time metrics, collapsible panel, live FSM states |
| **Vehicle asset** | PNG symbol rotated by NavCore bearing on the snapped coordinate |
| **Foreground GPS** | Permission handling and real-device tracking |
| **Scenario replay** | Reproducible JSON navigation scenario fixtures |
| **Native voice guidance** | `VoiceTriggerEngine` + `expo-speech`, toggled in the interface |
| **Arrival estimate** | Local `ETAEngine` remaining time and arrival time |
| **Manual tunnel test** | Explicit, isolated dead-reckoning test with an estimated-position banner |
| **Stop and reset** | Fully stop a session or reload the original route |

> [!IMPORTANT]
> This POC demonstrates the key V2 deterministic behavior: a persistent corridor breach transitions the state from `DEVIATING` to `OFF_ROUTE` using **GPS timestamps** (rather than React render cadence), ensuring consistent behavior regardless of device frame rate.

---

## Pipeline Architecture

```text
GPS fix
  → filtering / bearing
  → snapping onto route geometry
  → dynamic corridor
  → OffRouteFSM (DEVIATING → OFF_ROUTE after 2s GPS time)
  → progress / instructions / public state
  → MapLibre rendering + Valhalla rerouting
```

### SDK Packages Used

| Package | Version | Role |
|---|---|---|
| `@ingissa/navcore-core` | `^2.1.0` | Navigation engine, FSM, corridor |
| `@ingissa/navcore-react-native` | `^2.1.0` | React Native hooks, `useNavCore`, selectors |
| `@ingissa/navcore-simulator` | `^2.1.0` | Deviation trajectory generator |

---

## Prerequisites

- Node.js 20+
- `npx expo` (Expo CLI)
- Android emulator or physical Android device (USB debugging enabled)
- **Native build toolchain** (required for `@maplibre/maplibre-react-native` — Expo Go is **not** supported):
  - **Android**: Android Studio / Android SDK + JDK 17 (`ANDROID_HOME` configured) for `npx expo run:android`
  - **iOS** (macOS only): Xcode + CocoaPods for `npx expo run:ios`
- Internet connectivity (uses `https://valhalla1.openstreetmap.de` by default — see [Directions Providers](../../docs/directions-providers.md) for local Valhalla, or set `EXPO_PUBLIC_ROUTE_MODE=fixture` for offline fixtures)
- Optional NavCore Suite license key for Pro modules in production (see [Licensing & Offline Verification](../../docs/licensing.md))

---

## Installation

```bash
cd apps/navigation-poc
npm install
```

---

## Configuration

```bash
cp .env.example .env
```

Edit `.env`:

```env
APP_VARIANT=development
EXPO_PUBLIC_ROUTE_MODE=valhalla
EXPO_PUBLIC_VALHALLA_URL=https://valhalla1.openstreetmap.de
EXPO_PUBLIC_NAVCORE_LICENSE_KEY=<your-license-key>
EXPO_PUBLIC_NAVCORE_APPLICATION_ID=com.ingissa.navcore.poc
EXPO_PUBLIC_NAVCORE_DEV_MODE=true
```

> [!NOTE]
> By default, `.env.example` uses the public Valhalla instance (`https://valhalla1.openstreetmap.de`) so the app routes live out of the box without running a local server.

> [!NOTE]
> To point at a local Valhalla server instead, set `EXPO_PUBLIC_VALHALLA_URL=http://10.0.2.2:8002` (from an Android emulator) or your machine's LAN IP (from a physical device). Set `EXPO_PUBLIC_ROUTE_MODE=fixture` to use offline bundled JSON fixtures instead.

> [!NOTE]
> This POC must run in **development mode** with `EXPO_PUBLIC_NAVCORE_DEV_MODE=true`. It unlocks the Pro modules demonstrated here (voice, ETA, and dead reckoning). In release/production builds (`globalThis.__DEV__ === false` or `NODE_ENV === 'production'`), `isDev` is ignored and a valid Suite license key bound to `applicationId` would be required.

---

## Running the App

> [!IMPORTANT]
> Because `navigation-poc` includes native modules (`@maplibre/maplibre-react-native`, `expo-location`), **running `npx expo start --dev-client` on a fresh emulator or device fails with**:
> `CommandError: No development build (com.ingissa.navcore.poc) for this project is installed.`
> You must build and install the development build first (`npx expo run:android` or `npx expo run:ios`).

### 1. First run (or after native dependency / `.env` `APP_VARIANT` changes)

Make sure your Android emulator is running (or a physical device is connected via ADB) and run:

```bash
# Build native Android app (com.ingissa.navcore.poc), install it, and start Metro
npx expo run:android

# Or on macOS for iOS:
npx expo run:ios
```

### 2. Subsequent runs (once `com.ingissa.navcore.poc` is already installed)

```bash
# Start Metro dev server for JS/TS changes without rebuilding native code
npx expo start --dev-client
```

---

## Navigation States (HUD)

| HUD Label | Meaning |
|---|---|
| `ON ROUTE` | Vehicle inside corridor, active navigation |
| `APPROACHING ROUTE` | Session started, moving toward route start |
| `DEVIATION · CONFIRMING FOR 2 s` | Outside corridor — NavCore FSM accumulating GPS time |
| `OFF ROUTE · CONFIRMED` | 2s elapsed outside corridor — rerouting triggered |
| `RECALCULATING · REQUESTED` | Valhalla request dispatched |
| `RECALCULATING · RECEIVED` | Valhalla responded, applying new route |
| `RECALCULATING · RESUMING` | New route loaded, navigation resumed |

---

## Deviation Scenario (Main Demo)

1. Start a navigation session (real GPS or map point)
2. Wait for the `ON ROUTE` state
3. Tap **"Simulate deviation here"** — triggers a simulated 10s / 51-point GPS trajectory from the current position
4. Observe `DEVIATION · CONFIRMING FOR 2 s` — NavCore times the corridor breach
5. After ~2 seconds, `OFF ROUTE · CONFIRMED` appears and rerouting begins
6. The dashed pink trajectory shows the simulated path; the red trace marks the confirmed deviation

> [!NOTE]
> The simulated trajectory is **visually distinct** (dashed pink). Real GPS behavior is separate from simulation mode.

---

## Replay Modes

| Env Variable | Value | Effect |
|---|---|---|
| `EXPO_PUBLIC_ROUTE_MODE` | `fixture` | Uses bundled JSON fixtures instead of Valhalla |
| `EXPO_PUBLIC_NAVCORE_REPLAY_DIAGNOSTICS` | `true` | Detailed replay diagnostics logs |
| `EXPO_PUBLIC_NAVCORE_CAPTURED_REPLAY` | `true` | Replays a captured wrong-turn GPS trace |

## Guidance features

- **Voice**: the `Voice on/off` control enables native TTS. `VoiceTriggerEngine` decides when to announce an instruction and deduplicates cues; `expo-speech` speaks it on the device.
- **ETA**: the top panel shows locally calculated remaining time and estimated arrival from a rolling speed average.
- **Manual tunnel test**: `Test tunnel` starts a five-second, visual-only dead-reckoning prediction from the last snapped GPS anchor. It never fabricates a GPS fix or advances routing progress, and is stopped/disabled during replay, deviation, or rerouting. The `TUNNEL TEST · POSITION ESTIMATED` banner distinguishes it from real GPS.
- **Stop navigation**: stops GPS, replay, TTS, rerouting, and the NavCore session. `Reset demo` then reloads the original route and creates a clean session; it never reuses a rerouted route.

---

## Project Structure

```text
apps/navigation-poc/
├── App.tsx                          # Root component and full orchestration
├── app.json / app.config.js         # Expo configuration
├── metro.config.js                  # Metro configuration
├── tsconfig.json                    # Strict TypeScript config
├── index.ts                         # Expo entry point
├── .env.example                     # Documented environment variables
├── assets/                          # App icons and vehicle sprite
├── plugins/
│   └── withAndroidCleartextTraffic.js  # Expo plugin (APP_VARIANT=development HTTP only)
├── src/
│   ├── components/
│   │   └── GuidanceMap.tsx          # MapLibre map + overlays
│   ├── location/
│   │   ├── locationSample.ts        # GPS sample types
│   │   └── useForegroundLocation.ts # Foreground GPS hook
│   ├── navigation/
│   │   ├── atomicSessionStart.ts    # Atomic session startup
│   │   ├── freshReroute.ts          # Rerouting from current position
│   │   ├── licenseRuntimeDiagnostics.ts
│   │   ├── navigationViewModel.ts   # HUD/state ViewModel
│   │   ├── rerouteAttemptCoordinator.ts
│   │   ├── timestampedReplay.ts     # Replay with real GPS timestamps
│   │   ├── types.ts                 # Internal types
│   │   ├── useNavigationSession.ts  # Navigation session hook
│   │   ├── useReplaySource.ts       # GPS source: real or replay
│   │   ├── useRerouteOnOffRoute.ts  # Reroute trigger
│   │   ├── wrongTurnReplay.ts       # Wrong-turn scenario
│   │   └── fixtures/
│   │       └── capturedWrongTurnReplay.ts
│   └── routing/
│       ├── routeMetrics.ts          # Progress and distance helpers
│       ├── valhallaAdapter.ts       # Valhalla → NavCore route adapter
│       ├── valhallaClient.ts        # Valhalla HTTP client
│       └── valhallaFixture.ts       # Static Valhalla fixture
└── tests/
    └── fixtures/
        └── navigation/
            └── key-mode-fixtures.json  # Reproducible GPS scenarios
```

---

## Known Limitations

- Android only (iOS untested)
- No background location tracking
- OpenFreeMap tiles require internet connectivity (Valhalla can run 100% locally)
- No offline map tiles
- Offline license revocation is not instantaneous (inherent to offline ECDSA verification)
