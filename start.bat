@echo off
REM One-command Intel Mode start script for Windows (Intel AI PC)
REM Priority fallback chain: NPU -> iGPU (GPU) -> CPU
if not exist .venv (
  python -m venv .venv
)
call .venv\Scripts\activate.bat
pip install -r helper\requirements.txt
python helper\openvino_pose_server.py --export --device AUTO
