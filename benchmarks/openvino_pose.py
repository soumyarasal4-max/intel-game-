"""
Lean Rider — OpenVINO Pose Benchmark Script (NPU / GPU / CPU)

Enumerates available OpenVINO devices on an Intel AI PC in NPU -> GPU -> CPU
order, skips any missing devices, runs warm-up + 15-second timed inference on
each available device, prints Mean / p50 / p95 latency (ms) and throughput
(FPS), and exports benchmarks/results.json, benchmarks/results.md, and
benchmarks/results.svg.
"""

import argparse
import json
import os
import platform
import sys
import time
from typing import Any, Dict, List, Tuple

import numpy as np

try:
    import openvino as ov
except ImportError:
    print("Error: openvino is not installed. Run: pip install -r benchmarks/requirements.txt")
    sys.exit(1)


TARGET_DEVICES = ["NPU", "GPU", "CPU"]
WARMUP_ITERS = 30


def detect_devices(core: ov.Core) -> Tuple[List[str], Dict[str, str]]:
    available = core.available_devices
    print(f"Detected OpenVINO devices: {available}")
    matched: List[str] = []
    names: Dict[str, str] = {}
    for dev in TARGET_DEVICES:
        raw_match = next((d for d in available if d == dev or d.startswith(f"{dev}.")), None)
        if raw_match:
            matched.append(dev)
            try:
                full = core.get_property(raw_match, "FULL_DEVICE_NAME")
                names[dev] = str(full) if full else dev
            except Exception:
                names[dev] = dev
        else:
            print(f"  [skip] {dev} not available on this machine")
    return matched, names


def export_yolov8n_pose(output_dir: str) -> str:
    try:
        from ultralytics import YOLO
    except ImportError:
        print("ultralytics is required for --export-yolov8n. Install it or pass --model path/to/model.xml")
        sys.exit(1)

    os.makedirs(output_dir, exist_ok=True)
    print("Downloading/exporting yolov8n-pose to OpenVINO IR (FP16)...")
    model = YOLO("yolov8n-pose.pt")
    exported_path = model.export(format="openvino", half=True, imgsz=640)
    xml_path = os.path.join(exported_path, "yolov8n-pose.xml")
    if not os.path.exists(xml_path):
        raise FileNotFoundError(f"Expected OpenVINO IR XML at {xml_path}")
    return xml_path


def benchmark_device(
    core: ov.Core, model_path: str, device: str, duration_sec: float = 15.0
) -> Tuple[float, float, float, float, int]:
    model = core.read_model(model_path)

    input_port = model.input(0)
    partial_shape = input_port.get_partial_shape()
    if partial_shape.is_dynamic:
        model.reshape({input_port.any_name: [1, 3, 640, 640]})

    compiled = core.compile_model(model, device)
    infer_request = compiled.create_infer_request()

    in_tensor = compiled.input(0)
    shape = list(in_tensor.shape)
    dtype = np.float16 if in_tensor.element_type == ov.Type.f16 else np.float32
    dummy_frame = np.random.rand(*shape).astype(dtype)

    print(f"Running {device}: {WARMUP_ITERS} warm-up + ~{duration_sec:.0f}s timed run...")
    for _ in range(WARMUP_ITERS):
        infer_request.infer({0: dummy_frame})

    latencies_ms: List[float] = []
    t_total_start = time.perf_counter()
    while time.perf_counter() - t_total_start < duration_sec:
        t0 = time.perf_counter()
        infer_request.infer({0: dummy_frame})
        latencies_ms.append((time.perf_counter() - t0) * 1000.0)
    total_sec = max(0.001, time.perf_counter() - t_total_start)

    arr = np.array(latencies_ms, dtype=np.float64)
    mean_ms = float(np.mean(arr))
    p50_ms = float(np.percentile(arr, 50))
    p95_ms = float(np.percentile(arr, 95))
    fps = len(latencies_ms) / total_sec
    return mean_ms, p50_ms, p95_ms, fps, len(latencies_ms)


def save_outputs(
    json_path: str,
    machine_name: str,
    cpu_name: str,
    model_path: str,
    device_names: Dict[str, str],
    duration_sec: float,
    json_rows: List[Dict[str, Any]],
) -> None:
    date_str = time.strftime("%Y-%m-%d", time.localtime())
    timestamp_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    model_name = os.path.basename(model_path)

    out_dir = os.path.dirname(json_path) or "benchmarks"
    os.makedirs(out_dir, exist_ok=True)

    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(
            {
                "app": "Lean Rider",
                "machineName": machine_name,
                "date": date_str,
                "cpuModel": cpu_name,
                "deviceNames": device_names,
                "model": model_name,
                "durationSecPerDevice": duration_sec,
                "results": json_rows,
                "timestampIso": timestamp_iso,
            },
            f,
            indent=2,
        )

    md_path = os.path.join(out_dir, "results.md")
    lines = [
        "# Lean Rider — Measured OpenVINO Benchmark Results",
        "",
        f"- **Machine**: `{machine_name}`",
        f"- **Date**: `{date_str}`",
        f"- **CPU**: `{cpu_name}`",
        f"- **Model**: `{model_name}`",
        f"- **Duration per device**: `{duration_sec:.0f}s`",
        "",
        "| Device | Runtime Name | Samples | Mean (ms) | p50 (ms) | p95 (ms) | Pose FPS |",
        "| :--- | :--- | :---: | :---: | :---: | :---: | :---: |",
    ]
    for r in json_rows:
        dev = str(r["device"])
        lines.append(
            f"| {dev} | {r.get('deviceName', dev)} | {r['samples']} | {r['meanLatencyMs']} | "
            f"{r['p50LatencyMs']} | {r['p95LatencyMs']} | {r['poseFps']} |"
        )
    for missing in [d for d in TARGET_DEVICES if not any(r["device"] == d for r in json_rows)]:
        lines.append(f"| {missing} | not available on this machine | — | — | — | — | — |")

    with open(md_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")

    svg_path = os.path.join(out_dir, "results.svg")
    max_fps = max([float(r["poseFps"]) for r in json_rows] + [1.0])
    chart_h = 80 + len(json_rows) * 44
    bars = []
    for idx, r in enumerate(json_rows):
        y = 58 + idx * 44
        fps = float(r["poseFps"])
        bar_w = max(8, int((fps / max_fps) * 320))
        dev = str(r["device"])
        color = "#38BDF8" if dev == "NPU" else "#34D399" if dev == "GPU" else "#FBBF24"
        bars.append(
            f'<text x="16" y="{y + 18}" fill="#E2E8F0" font-family="monospace" font-size="13" font-weight="bold">{dev}</text>'
            f'<rect x="76" y="{y + 4}" width="{bar_w}" height="18" rx="4" fill="{color}" />'
            f'<text x="{84 + bar_w}" y="{y + 18}" fill="#F8FAFC" font-family="monospace" font-size="12">{fps:.1f} FPS ({r["meanLatencyMs"]} ms avg, {r["p95LatencyMs"]} ms p95)</text>'
        )
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="680" height="{chart_h}" viewBox="0 0 680 {chart_h}">'
        f'<rect width="680" height="{chart_h}" fill="#0F172A" rx="12" />'
        f'<text x="16" y="26" fill="#F8FAFC" font-family="sans-serif" font-size="14" font-weight="bold">Lean Rider OpenVINO Benchmark — {machine_name} ({date_str})</text>'
        f'<text x="16" y="42" fill="#94A3B8" font-family="monospace" font-size="11">{cpu_name} · {model_name}</text>'
        + "".join(bars)
        + "</svg>"
    )
    with open(svg_path, "w", encoding="utf-8") as f:
        f.write(svg)
    print(f"Saved results to {json_path}, {md_path}, and {svg_path}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Lean Rider OpenVINO Pose Benchmark")
    parser.add_argument(
        "--model",
        type=str,
        default="benchmarks/models/yolov8n-pose_openvino_model/yolov8n-pose.xml",
        help="Path to OpenVINO IR .xml pose model",
    )
    parser.add_argument(
        "--export-yolov8n",
        action="store_true",
        help="Download and export yolov8n-pose to OpenVINO IR before benchmarking",
    )
    parser.add_argument(
        "--duration",
        type=float,
        default=15.0,
        help="Seconds to benchmark each available OpenVINO device (default: 15)",
    )
    parser.add_argument(
        "--json",
        type=str,
        default="benchmarks/results.json",
        help="Path to save benchmark results JSON",
    )
    args = parser.parse_args()

    model_path = args.model
    if args.export_yolov8n or not os.path.exists(model_path):
        if not args.export_yolov8n:
            print(f"Model not found at {model_path}.")
            print("Pass --export-yolov8n to export YOLOv8n-pose, or specify --model <path.xml>.")
            sys.exit(1)
        model_path = export_yolov8n_pose("benchmarks/models")

    core = ov.Core()
    machine_name = platform.node() or "Windows-PC"
    targets, device_names = detect_devices(core)
    cpu_name = device_names.get("CPU") or platform.processor() or "Intel CPU"
    if not targets:
        print("No NPU/GPU/CPU OpenVINO devices available.")
        sys.exit(1)

    results: Dict[str, Tuple[float, float, float, float, int]] = {}
    json_rows: List[Dict[str, Any]] = []
    for dev in targets:
        try:
            mean_ms, p50_ms, p95_ms, fps, samples = benchmark_device(
                core, model_path, dev, duration_sec=args.duration
            )
            results[dev] = (mean_ms, p50_ms, p95_ms, fps, samples)
            json_rows.append(
                {
                    "device": dev,
                    "deviceName": device_names.get(dev, dev),
                    "samples": samples,
                    "meanLatencyMs": round(mean_ms, 2),
                    "p50LatencyMs": round(p50_ms, 2),
                    "p95LatencyMs": round(p95_ms, 2),
                    "poseFps": round(fps, 1),
                }
            )
        except Exception as exc:
            print(f"  [error] Failed on {dev}: {exc}")

    print(f"\nOpenVINO Pose Benchmark Results ({args.duration:.0f}s per device)")
    print(f"Machine: {machine_name} | CPU: {cpu_name}")
    print(f"Model: {model_path}")
    print("-" * 76)
    print(f"{'Device':<10} {'Samples':>8} {'Mean (ms)':>12} {'p50 (ms)':>12} {'p95 (ms)':>12} {'FPS':>10}")
    print("-" * 76)
    for dev, (mean_ms, p50_ms, p95_ms, fps, samples) in results.items():
        print(f"{dev:<10} {samples:>8} {mean_ms:>12.2f} {p50_ms:>12.2f} {p95_ms:>12.2f} {fps:>10.1f}")
    print("-" * 76)

    save_outputs(
        args.json,
        machine_name,
        cpu_name,
        model_path,
        device_names,
        args.duration,
        json_rows,
    )


if __name__ == "__main__":
    main()
