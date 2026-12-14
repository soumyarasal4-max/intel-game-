#!/usr/bin/env bash
set -euo pipefail

if [ ! -d ".venv" ]; then
  python3 -m venv .venv
fi
source .venv/bin/activate
pip install -r helper/requirements.txt
python helper/openvino_pose_server.py --export --device NPU
