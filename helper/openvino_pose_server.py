"""
Lean Rider — Intel Mode Local OpenVINO Pose WebSocket Server

Captures the local webcam, runs YOLOv8n-pose (OpenVINO IR) using priority
fallback order NPU -> iGPU (GPU) -> CPU via OpenVINO Runtime in a separate OS
process, and streams normalized steering values, gestures, real device names,
and latency telemetry over ws://localhost:8765.

Privacy: Runs 100% offline. Camera frames are never saved or sent over the network.
"""

import argparse
import asyncio
import json
import os
import platform
import sys
import time
from typing import Any, Dict, List, Optional, Set, Tuple

import cv2
import numpy as np

try:
    import psutil
except ImportError:
    psutil = None

try:
    import openvino as ov
except ImportError:
    print("Error: openvino is missing. Run: pip install -r helper/requirements.txt")
    sys.exit(1)

try:
    import websockets
except ImportError:
    print("Error: websockets is missing. Run: pip install -r helper/requirements.txt")
    sys.exit(1)


# Strict priority fallback chain inside OpenVINO
TARGET_DEVICES = ["NPU", "GPU", "CPU"]


def export_yolov8n_pose(output_dir: str) -> str:
    try:
        from ultralytics import YOLO
    except ImportError:
        print("ultralytics is required to auto-export yolov8n-pose. Install requirements first.")
        sys.exit(1)

    os.makedirs(output_dir, exist_ok=True)
    print("Exporting yolov8n-pose to OpenVINO IR (FP16)...")
    model = YOLO("yolov8n-pose.pt")
    exported_dir = model.export(format="openvino", half=True, imgsz=640)
    xml_path = os.path.join(exported_dir, "yolov8n-pose.xml")
    if not os.path.exists(xml_path):
        raise FileNotFoundError(f"Expected OpenVINO IR XML at {xml_path}")
    return xml_path


def write_benchmark_artifacts(
    machine_name: str,
    cpu_model: str,
    model_name: str,
    device_names: Dict[str, str],
    duration_sec: float,
    results: List[Dict[str, Any]],
) -> None:
    os.makedirs("benchmarks", exist_ok=True)
    date_str = time.strftime("%Y-%m-%d", time.localtime())
    timestamp_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

    json_path = os.path.join("benchmarks", "results.json")
    payload = {
        "app": "Lean Rider",
        "machineName": machine_name,
        "date": date_str,
        "cpuModel": cpu_model,
        "deviceNames": device_names,
        "model": model_name,
        "durationSecPerDevice": duration_sec,
        "results": results,
        "timestampIso": timestamp_iso,
    }
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)

    md_path = os.path.join("benchmarks", "results.md")
    lines = [
        "# Lean Rider — Measured OpenVINO Benchmark Results",
        "",
        f"- **Machine**: `{machine_name}`",
        f"- **Date**: `{date_str}`",
        f"- **CPU**: `{cpu_model}`",
        f"- **Model**: `{model_name}`",
        f"- **Duration per device**: `{duration_sec:.0f}s`",
        "",
        "| Device | Runtime Name | Samples | Mean (ms) | p50 (ms) | p95 (ms) | Pose FPS |",
        "| :--- | :--- | :---: | :---: | :---: | :---: | :---: |",
    ]
    for r in results:
        dev = str(r.get("device", ""))
        dname = r.get("deviceName") or device_names.get(dev, dev)
        lines.append(
            f"| {dev} | {dname} | {r.get('samples', 0)} | {r.get('meanLatencyMs', 0)} | "
            f"{r.get('p50LatencyMs', 0)} | {r.get('p95LatencyMs', 0)} | {r.get('poseFps', 0)} |"
        )
    missing = [d for d in TARGET_DEVICES if not any(str(r.get("device")) == d for r in results)]
    for m in missing:
        lines.append(f"| {m} | not available on this machine | — | — | — | — | — |")

    with open(md_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")

    # Crisp standalone SVG bar chart for Pose FPS & Mean Latency
    svg_path = os.path.join("benchmarks", "results.svg")
    max_fps = max([float(r.get("poseFps", 0)) for r in results] + [1.0])
    chart_h = 80 + len(results) * 44
    svg_rows: List[str] = []
    for idx, r in enumerate(results):
        y = 58 + idx * 44
        fps = float(r.get("poseFps", 0))
        mean_ms = float(r.get("meanLatencyMs", 0))
        p95_ms = float(r.get("p95LatencyMs", 0))
        bar_w = max(8, int((fps / max_fps) * 320))
        dev = str(r.get("device", ""))
        color = "#38BDF8" if dev == "NPU" else "#34D399" if dev == "GPU" else "#FBBF24"
        svg_rows.append(
            f'<text x="16" y="{y + 18}" fill="#E2E8F0" font-family="monospace" font-size="13" font-weight="bold">{dev}</text>'
            f'<rect x="76" y="{y + 4}" width="{bar_w}" height="18" rx="4" fill="{color}" />'
            f'<text x="{84 + bar_w}" y="{y + 18}" fill="#F8FAFC" font-family="monospace" font-size="12">{fps:.1f} FPS ({mean_ms:.1f} ms avg, {p95_ms:.1f} ms p95)</text>'
        )
    svg_content = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="680" height="{chart_h}" viewBox="0 0 680 {chart_h}">'
        f'<rect width="680" height="{chart_h}" fill="#0F172A" rx="12" />'
        f'<text x="16" y="26" fill="#F8FAFC" font-family="sans-serif" font-size="14" font-weight="bold">Lean Rider OpenVINO Benchmark — {machine_name} ({date_str})</text>'
        f'<text x="16" y="42" fill="#94A3B8" font-family="monospace" font-size="11">{cpu_model} · {model_name}</text>'
        + "".join(svg_rows)
        + "</svg>"
    )
    with open(svg_path, "w", encoding="utf-8") as f:
        f.write(svg_content)

    print(f"Saved measured benchmarks to {json_path}, {md_path}, and {svg_path}")


class OpenVINOPoseRunner:
    def __init__(self, model_path: str, initial_device: str = "AUTO") -> None:
        self.core = ov.Core()
        self.model_path = model_path
        self.machine_name = platform.node() or "Windows-PC"
        self.available_devices, self.device_names = self._detect_devices()
        if not self.available_devices:
            raise RuntimeError("No NPU/GPU/CPU OpenVINO devices detected.")

        self.cpu_model = self.device_names.get("CPU") or platform.processor() or "Intel x86_64 CPU"
        self.base_model = self.core.read_model(self.model_path)
        input_port = self.base_model.input(0)
        if input_port.get_partial_shape().is_dynamic:
            self.base_model.reshape({input_port.any_name: [1, 3, 640, 640]})

        self.compiled = None
        self.infer_request = None
        self.input_h = 640
        self.input_w = 640
        self.is_f16 = False
        self.active_device = ""
        self.device_choice_reason = ""

        self._select_with_fallback(initial_device)

        self.smooth_steer = 0.0
        self.distracted_since: Optional[float] = None
        if psutil is not None:
            psutil.cpu_percent(interval=None)

    def _detect_devices(self) -> Tuple[List[str], Dict[str, str]]:
        raw = self.core.available_devices
        found: List[str] = []
        names: Dict[str, str] = {}
        for target in TARGET_DEVICES:
            matched = next((d for d in raw if d == target or d.startswith(f"{target}.")), None)
            if matched:
                found.append(target)
                try:
                    full = self.core.get_property(matched, "FULL_DEVICE_NAME")
                    names[target] = str(full) if full else target
                except Exception:
                    names[target] = target
        return found, names

    def _select_with_fallback(self, preferred: str) -> None:
        pref = preferred.upper().strip()
        if pref == "AUTO" or pref not in self.available_devices:
            candidates = list(self.available_devices)
        else:
            candidates = [pref] + [d for d in self.available_devices if d != pref]

        last_err: Optional[Exception] = None
        for dev in candidates:
            try:
                self.compile_for_device(dev)
                if dev == "NPU":
                    self.device_choice_reason = (
                        f"Selected NPU ({self.device_names.get('NPU', 'NPU')}) first in NPU -> iGPU -> CPU chain."
                    )
                elif dev == "GPU":
                    npu_note = "NPU unavailable on this machine; " if "NPU" not in self.available_devices else ""
                    self.device_choice_reason = (
                        f"{npu_note}selected OpenVINO iGPU ({self.device_names.get('GPU', 'GPU')})."
                    )
                else:
                    self.device_choice_reason = (
                        f"Selected OpenVINO CPU ({self.device_names.get('CPU', 'CPU')})."
                    )
                return
            except Exception as exc:
                last_err = exc
                print(f"Compile failed on {dev}, falling back to next device: {exc}")

        raise RuntimeError(f"All OpenVINO devices failed to compile model: {last_err}")

    def compile_for_device(self, device: str) -> None:
        if device not in self.available_devices:
            return
        print(f"Compiling OpenVINO pose model for {device}...")
        compiled = self.core.compile_model(self.base_model, device)
        in_port = compiled.input(0)
        shape = list(in_port.shape)
        self.input_h = int(shape[2]) if len(shape) == 4 else 640
        self.input_w = int(shape[3]) if len(shape) == 4 else 640
        self.is_f16 = in_port.element_type == ov.Type.f16
        self.compiled = compiled
        self.infer_request = compiled.create_infer_request()
        self.active_device = device
        self.device_choice_reason = (
            f"Active OpenVINO {device} ({self.device_names.get(device, device)})."
        )
        print(f"Active OpenVINO device: {device} ({self.device_names.get(device, device)})")

    def infer_frame(self, bgr_frame: np.ndarray) -> Tuple[float, float, bool, bool, str, bool]:
        """Returns (steer [-1..1], latency_ms, pose_detected, is_distracted, speed_gesture, shield_gesture)."""
        if self.infer_request is None:
            return 0.0, 0.0, False, False, "neutral", False

        resized = cv2.resize(bgr_frame, (self.input_w, self.input_h))
        rgb = cv2.cvtColor(resized, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
        chw = np.transpose(rgb, (2, 0, 1))[None, ...]
        if self.is_f16:
            chw = chw.astype(np.float16)

        t0 = time.perf_counter()
        outputs = self.infer_request.infer({0: chw})
        latency_ms = (time.perf_counter() - t0) * 1000.0

        out_arr = next(iter(outputs.values()))
        preds = np.squeeze(out_arr)
        if preds.ndim == 2 and preds.shape[0] == 56:
            preds = preds.T  # [8400, 56]

        if preds.ndim != 2 or preds.shape[1] < 56:
            return self.smooth_steer * 0.9, latency_ms, False, False, "neutral", False

        confs = preds[:, 4]
        best_idx = int(np.argmax(confs))
        if float(confs[best_idx]) < 0.35:
            self.distracted_since = None
            return self.smooth_steer * 0.9, latency_ms, False, False, "neutral", False

        kpts = preds[best_idx, 5:].reshape(17, 3)
        nose = kpts[0]
        l_ear = kpts[3]
        r_ear = kpts[4]
        l_sh = kpts[5]
        r_sh = kpts[6]
        l_wr = kpts[9]
        r_wr = kpts[10]

        if l_sh[2] < 0.25 or r_sh[2] < 0.25 or nose[2] < 0.25:
            return self.smooth_steer * 0.9, latency_ms, False, False, "neutral", False

        sh_mid_x = 0.5 * (float(l_sh[0]) + float(r_sh[0]))
        sh_width = max(24.0, abs(float(l_sh[0]) - float(r_sh[0])))

        raw_offset = -((float(nose[0]) - sh_mid_x) / sh_width)
        tilt = -np.arctan2(float(l_sh[1]) - float(r_sh[1]), float(l_sh[0]) - float(r_sh[0]))
        combined = raw_offset * 0.72 + float(np.clip(tilt / 0.45, -1.0, 1.0)) * 0.28
        scaled = float(np.clip(combined * 1.9, -1.0, 1.0))

        self.smooth_steer = 0.65 * self.smooth_steer + 0.35 * scaled
        steer = self.smooth_steer if abs(self.smooth_steer) > 0.06 else 0.0

        # Left hand up = Shield Bubble | Right hand up = Gas | Both hands up = Brake
        left_up = l_wr[2] > 0.3 and float(l_wr[1]) < float(l_sh[1]) - 18.0
        right_up = r_wr[2] > 0.3 and float(r_wr[1]) < float(r_sh[1]) - 18.0
        shield_gesture = bool(left_up and not right_up)
        if left_up and right_up:
            speed_gesture = "brake"
        elif right_up:
            speed_gesture = "accel"
        else:
            speed_gesture = "neutral"

        is_distracted = False
        if l_ear[2] > 0.25 and r_ear[2] > 0.25:
            ear_span = max(12.0, abs(float(l_ear[0]) - float(r_ear[0])))
            ear_mid = 0.5 * (float(l_ear[0]) + float(r_ear[0]))
            yaw_ratio = abs(float(nose[0]) - ear_mid) / ear_span
            if yaw_ratio > 0.35:
                if self.distracted_since is None:
                    self.distracted_since = time.monotonic()
                elif time.monotonic() - self.distracted_since > 1.2:
                    is_distracted = True
            else:
                self.distracted_since = None

        return float(steer), float(latency_ms), True, is_distracted, speed_gesture, shield_gesture

    def benchmark_all_devices(self, duration_sec: float = 15.0) -> List[Dict[str, Any]]:
        prev_device = self.active_device
        results: List[Dict[str, Any]] = []
        for dev in self.available_devices:
            try:
                self.compile_for_device(dev)
                if self.infer_request is None:
                    continue
                dtype = np.float16 if self.is_f16 else np.float32
                dummy = np.random.rand(1, 3, self.input_h, self.input_w).astype(dtype)
                for _ in range(15):
                    self.infer_request.infer({0: dummy})

                latencies: List[float] = []
                t_start = time.perf_counter()
                while time.perf_counter() - t_start < duration_sec:
                    t0 = time.perf_counter()
                    self.infer_request.infer({0: dummy})
                    latencies.append((time.perf_counter() - t0) * 1000.0)
                elapsed = max(0.001, time.perf_counter() - t_start)
                arr = np.array(latencies, dtype=np.float64)
                results.append(
                    {
                        "device": dev,
                        "deviceName": self.device_names.get(dev, dev),
                        "samples": int(len(latencies)),
                        "meanLatencyMs": round(float(np.mean(arr)), 2),
                        "p50LatencyMs": round(float(np.percentile(arr, 50)), 2),
                        "p95LatencyMs": round(float(np.percentile(arr, 95)), 2),
                        "poseFps": round(len(latencies) / elapsed, 1),
                    }
                )
            except Exception as exc:
                print(f"Benchmark skipped for {dev}: {exc}")

        self.compile_for_device(prev_device)
        write_benchmark_artifacts(
            machine_name=self.machine_name,
            cpu_model=self.cpu_model,
            model_name=os.path.basename(self.model_path),
            device_names=self.device_names,
            duration_sec=duration_sec,
            results=results,
        )
        return results


async def run_server(runner: OpenVINOPoseRunner, camera_index: int, port: int) -> None:
    cap = cv2.VideoCapture(camera_index)
    if not cap.isOpened():
        raise RuntimeError(f"Could not open webcam index {camera_index}")

    cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)

    clients: Set[Any] = set()
    pending_device: Dict[str, Optional[str]] = {"next": None}
    pending_bench: Dict[str, Optional[float]] = {"duration": None}

    async def ws_handler(websocket: Any) -> None:
        clients.add(websocket)
        try:
            async for message in websocket:
                try:
                    msg = json.loads(message)
                    if msg.get("type") == "set_device" and msg.get("device"):
                        pending_device["next"] = str(msg["device"])
                    elif msg.get("type") == "run_benchmark":
                        pending_bench["duration"] = float(msg.get("durationSec", 15.0))
                except Exception:
                    pass
        finally:
            clients.discard(websocket)

    print(f"Lean Rider Intel Mode server listening on ws://localhost:{port}")
    print(f"Machine: {runner.machine_name} | CPU: {runner.cpu_model}")
    print(f"Available OpenVINO devices: {runner.device_names}")
    print(f"Selection reason: {runner.device_choice_reason}")
    print("Privacy: frames stay in memory and are never saved or sent.")

    async with websockets.serve(ws_handler, "127.0.0.1", port):
        frame_times: List[float] = []
        last_cpu_poll = 0.0
        cached_cpu_pct: Optional[float] = None
        try:
            while True:
                if pending_device["next"]:
                    target = pending_device["next"]
                    pending_device["next"] = None
                    runner.compile_for_device(target)

                if pending_bench["duration"] is not None:
                    dur = max(3.0, min(20.0, float(pending_bench["duration"])))
                    pending_bench["duration"] = None
                    bench_results = await asyncio.to_thread(runner.benchmark_all_devices, dur)
                    bench_payload = json.dumps(
                        {
                            "type": "benchmark_results",
                            "machineName": runner.machine_name,
                            "date": time.strftime("%Y-%m-%d", time.localtime()),
                            "cpuModel": runner.cpu_model,
                            "deviceNames": runner.device_names,
                            "model": os.path.basename(runner.model_path),
                            "durationSecPerDevice": dur,
                            "results": bench_results,
                        }
                    )
                    if clients:
                        await asyncio.gather(
                            *(c.send(bench_payload) for c in list(clients)),
                            return_exceptions=True,
                        )

                t_frame_start = time.perf_counter()
                ok, frame = cap.read()
                if not ok:
                    await asyncio.sleep(0.02)
                    continue

                steer, lat_ms, detected, distracted, speed_gesture, shield_gesture = runner.infer_frame(frame)
                pipeline_ms = (time.perf_counter() - t_frame_start) * 1000.0
                now = time.monotonic()
                frame_times.append(now)
                while frame_times and now - frame_times[0] > 1.0:
                    frame_times.pop(0)

                if psutil is not None and now - last_cpu_poll >= 0.5:
                    last_cpu_poll = now
                    cached_cpu_pct = round(float(psutil.cpu_percent(interval=None)), 1)

                payload = json.dumps(
                    {
                        "machineName": runner.machine_name,
                        "cpuModel": runner.cpu_model,
                        "devices": runner.available_devices,
                        "deviceNames": runner.device_names,
                        "activeDevice": runner.active_device,
                        "activeDeviceName": runner.device_names.get(runner.active_device, runner.active_device),
                        "deviceChoiceReason": runner.device_choice_reason,
                        "model": os.path.basename(runner.model_path),
                        "steer": round(steer, 4),
                        "speedGesture": speed_gesture,
                        "shieldGesture": shield_gesture,
                        "latencyMs": round(lat_ms, 2),
                        "pipelineMs": round(pipeline_ms, 2),
                        "cpuUtilPct": cached_cpu_pct,
                        "poseFps": len(frame_times),
                        "poseDetected": detected,
                        "isDistracted": distracted,
                        "sentAtEpochMs": round(time.time() * 1000.0, 2),
                    }
                )

                if clients:
                    await asyncio.gather(
                        *(c.send(payload) for c in list(clients)),
                        return_exceptions=True,
                    )

                await asyncio.sleep(0.005)
        finally:
            cap.release()


def main() -> None:
    parser = argparse.ArgumentParser(description="Lean Rider OpenVINO WebSocket Pose Helper")
    parser.add_argument(
        "--model",
        type=str,
        default="helper/models/yolov8n-pose_openvino_model/yolov8n-pose.xml",
        help="Path to OpenVINO IR .xml pose model",
    )
    parser.add_argument(
        "--export",
        action="store_true",
        help="Download and export yolov8n-pose to OpenVINO IR automatically",
    )
    parser.add_argument(
        "--device",
        type=str,
        default="AUTO",
        help="Initial device or AUTO for NPU -> GPU -> CPU chain",
    )
    parser.add_argument("--camera", type=int, default=0, help="OpenCV webcam index")
    parser.add_argument("--port", type=int, default=8765, help="WebSocket port")
    args = parser.parse_args()

    model_path = args.model
    if args.export or not os.path.exists(model_path):
        model_path = export_yolov8n_pose("helper/models")

    runner = OpenVINOPoseRunner(model_path=model_path, initial_device=args.device)
    try:
        asyncio.run(run_server(runner, camera_index=args.camera, port=args.port))
    except KeyboardInterrupt:
        print("\nIntel Mode helper stopped.")


if __name__ == "__main__":
    main()
