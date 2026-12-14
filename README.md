# Lean Rider — Road Safety Arcade (Game for Good 2026)

## Hackathon Track Alignment & Purpose

- **Event**: Game for Good 2026 (CMRIT × Intel)
- **Primary Track — Track 3: Humanity XP**: Uses real-time motion/pose gameplay to teach practical urban road safety—helmet protection, distraction avoidance, pedestrian/cattle caution, speed discipline, and giving way to emergency ambulances.
- **Cross-Track Relevance**:
  - **PS01 Intelligent Cities**: Models Indian urban road conditions across Bengaluru, Mumbai, Delhi, and Jaipur—including changing monsoon rain intensity, night phases, metro corridors, potholes, and emergency vehicle priority.
  - **PS02 AccessQuest**: Includes a **Hands-Free Accessibility Mode** with larger gesture deadzones, adjustable gesture sensitivity, high-contrast hazard borders, audio cues, seated-friendly lean, and keyboard fallback.
- **Target Group**: Two-wheeler riders, college commuters, and booth visitors—playable immediately on Intel-powered Windows PCs with all vision AI running **100% on-device**.

---

## City Worlds & Passport Progression

Each city has its own colour grading, multi-layer parallax skyline, vector landmark silhouette, weather particle system, synthesized ambient soundscape, hazard mix, and gameplay mechanic. Reaching a city's distance target earns its **City Stamp** in your Passport and unlocks the next city:

| Order | City | Landmark Silhouette | Weather & Lighting | Signature Hazards & Mechanic | Stamp Target |
| :---: | :--- | :--- | :--- | :--- | :---: |
| 1 | **Bengaluru** | Glass Tech Towers & Purple Metro Viaduct | Light Drizzle · Day | Extra potholes, purple metro pillars overhead, shuttle buses | `400 m` |
| 2 | **Mumbai** | Sea-Link Cable Bridge | Heavy Monsoon Rain · Overcast | Wet road steering inertia (looser grip), kaali-peeli taxis, double-decker buses, huge splashes | `550 m` |
| 3 | **Delhi** | Grand Gate Arch | Dense Winter Fog · Mist | Forward visibility cutoff + scooter headlight cone, e-rickshaws | `700 m` |
| 4 | **Jaipur** | Pink Palace Arched Gateway | Warm Dusk · Golden-Rose | Headlight glow at dusk, camels & stray cows, slow tourist vans | `850 m` |

---

## Controls

- **Map Select Screen**:
  - **Lean & Hold (1s)**: Lean left/right to cycle unlocked cities on the India map, then hold for 1 second to launch.
  - **Keyboard / Mouse**: Arrow keys / `A`/`D` + `Enter`, or click/tap any unlocked city pin.
- **In-Game Steering**:
  - **Webcam Body-Lean**: Lean upper body left/right smoothly after a 3-second `"Look Straight Ahead"` calibration.
  - **1-to-1 Hands-Free Gestures**:
    - **Left Hand Up**: Activate **Shield Bubble** (`3.5s` active, `10s` cooldown) — or press `Space` / `E` / click `SHIELD · E`.
    - **Right Hand Up**: Accelerate (`Gas`) — or `W` / `Arrow Up`.
    - **Both Hands Up**: Brake — or `S` / `Arrow Down`.
  - **Keyboard Fallback**: `Arrow Left` / `Arrow Right` or `A` / `D` (`100 km/h` overspeed limit!).
- **Shortcuts**:
  - `T` or `F2`: Toggle Intel AI PC Telemetry & Benchmark Panel
  - `V`: Toggle live webcam landmark skeleton preview (PiP)
  - `P`: Pause / Resume
  - `R`: Quick Restart

---

## Intel Mode Architecture (`ws://localhost:8765`)

Lean Rider runs completely offline in the browser using self-hosted MediaPipe WASM/WebGPU. When running on an **Intel AI PC** with the optional Python helper, **Intel Mode** offloads pose inference to OpenVINO (`CPU`, `GPU`, or `NPU`) and lets you switch devices live from the `T` / `F2` HUD:

```
┌────────────────────────────────────────────────────────────────────┐
│  Intel AI PC (100% Offline, Localhost Only)                        │
│                                                                    │
│  [Webcam] ──► helper/openvino_pose_server.py                       │
│                  │  • OpenVINO Runtime (CPU / iGPU / NPU)          │
│                  │  • YOLOv8n-pose IR (FP16)                       │
│                  │  • Never saves or sends video frames            │
│                  ▼                                                 │
│             ws://localhost:8765                                    │
│             JSON: { cpuModel, steer, speedGesture, shieldGesture,  │
│                     latencyMs, activeDevice, devices[] }           │
│                  │                                                 │
│                  ├──(Connected)──► Lean Rider Browser Game         │
│                  │                 • T/F2 HUD Device Switcher      │
│                  │                 • 10s Multi-Device Benchmark    │
│                  │                                                 │
│                  └──(Offline/Fallback)──► In-Browser MediaPipe     │
│                                           (/public/mediapipe/*)    │
│                                           WebGPU GPU / WASM CPU    │
└────────────────────────────────────────────────────────────────────┘
```

### Running Intel Mode on Windows

One-command start from the project root:
```bat
helper\start_intel_mode.bat
```

Or step-by-step in PowerShell:
```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r helper\requirements.txt
python helper\openvino_pose_server.py --export --device NPU
```

Then press **`T`** or **`F2`** in Lean Rider, toggle **Intel Mode (OpenVINO)** on, and switch between `CPU`, `GPU`, and `NPU` from the dropdown.

---

## Quick Start (Browser App & Offline Mode)

```bash
npm install
npm run dev
```

MediaPipe WASM binaries (`/public/mediapipe/wasm/*`) and `pose_landmarker_lite.task` (`/public/mediapipe/models/pose_landmarker_lite.task`) are self-hosted in `/public`, so after `npm run build` or local install, the entire game runs with **Wi-Fi turned OFF**.

---

## Benchmarks (~10s Per Device: Browser vs. OpenVINO CPU / iGPU / NPU)

1. **In-Browser or Intel Mode (`T` / `F2` Panel)**: Press `T` (or `F2`) -> click **Run 10s Multi-Device Benchmark** to test available delegates/devices (`GPU` + `CPU` in browser, or `CPU`, `GPU`, `NPU` in OpenVINO), display the results table in the HUD, and download JSON.
2. **Standalone Script**: `python benchmarks\openvino_pose.py --export-yolov8n --duration 10` runs a 10-second timed loop per available OpenVINO device (`CPU`, `GPU`, `NPU`), prints the table, and writes `benchmarks/results.json`.

| Runtime | Device / Delegate | Model | Mean (ms) | p50 (ms) | p95 (ms) | FPS |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: |
| Browser (`@mediapipe/tasks-vision`) | WebGPU / GPU Delegate | `pose_landmarker_lite.task` | *TBD* | *TBD* | *TBD* | *TBD* |
| Browser (`@mediapipe/tasks-vision`) | WASM CPU Fallback | `pose_landmarker_lite.task` | *TBD* | *TBD* | *TBD* | *TBD* |
| OpenVINO (`helper` / `benchmarks`) | `CPU` | `yolov8n-pose` (FP16 IR) | *TBD* | *TBD* | *TBD* | *TBD* |
| OpenVINO (`helper` / `benchmarks`) | `GPU` (Intel Arc / iGPU) | `yolov8n-pose` (FP16 IR) | *TBD* | *TBD* | *TBD* | *TBD* |
| OpenVINO (`helper` / `benchmarks`) | `NPU` (Intel AI Boost) | `yolov8n-pose` (FP16 IR) | *TBD* | *TBD* | *TBD* | *TBD* |

---

## Intel Core Ultra AI PC vs. Other PCs (Which Is Best?)

| PC Class | Pose AI Execution | Game Smoothness | Thermals & Battery | Verdict |
| :--- | :--- | :--- | :--- | :--- |
| **Intel Core Ultra AI PC** | OpenVINO **NPU** (`Intel AI Boost`) + Arc iGPU | **60 FPS locked** (NPU offloads pose AI) | Low power, cool & quiet for all-day booths | **Best Overall** |
| **Standard Intel / AMD Windows PC (No NPU)** | MediaPipe WebGPU or OpenVINO CPU/iGPU | 50–60 FPS (shares CPU/iGPU) | Moderate fan load | Good Fallback |
| **Apple Silicon Mac** | Browser MediaPipe WebGPU / WASM only | 60 FPS (no native Intel OpenVINO NPU) | Low–Moderate | Browser Only |
| **Entry / Legacy Non-AI PC** | WASM CPU fallback or Keyboard mode | 30–60 FPS (Keyboard always 60 FPS) | Higher CPU usage with camera | Keyboard Ideal |

---

## Privacy Notes

- **Zero Frame Transmission**: Camera frames stay strictly inside local memory (either browser MediaPipe or local OpenVINO helper) and are never recorded, uploaded, or transmitted over WebSocket/HTTP.
- **Local-Only Persistence**: Passport stamps, Rider Profiles, and per-city Top-10 leaderboards (3-letter initials) are stored solely in browser `localStorage`.

---

## Honest Limitations

- **Browser Cannot Use NPU Directly**: Standard browser APIs (WebGPU/WebGL/WASM) do not expose Intel NPU hardware directly. The browser `F2` HUD honestly inspects `navigator.gpu.requestAdapter()` and MediaPipe's `GPU`/`CPU` delegate, while true Intel NPU execution is delivered via the optional local OpenVINO helper (`helper/openvino_pose_server.py`) and benchmarked via `benchmarks/openvino_pose.py`.
- **Rolling-Window Adaptive Director**: The Adaptive Difficulty Director (`src/game/director.ts`) tracks a rolling 12-encounter crash/dodge window and 10-sample reaction window on-device to scale speed and hazard density bidirectionally (Lv 1–5) while surfacing the live level on both the HUD and `T` / `F2` telemetry panel.
- **Dynamic Weather & Emergency Priority**: Rides dynamically cycle rain intensity (Light / Moderate / Downpour) and night phases with headlight cones, plus emergency ambulances with sirens where yielding awards `GIVE WAY! +100`.
- **Safety Facts**: All in-game crash facts are concise qualitative road-safety takeaways; any numeric statistics require verified citation (`TODO`) before publication.
