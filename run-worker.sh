#!/usr/bin/env bash
# Starts the transcription worker with the pip-installed cuBLAS/cuDNN on the library path.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
NV="$("$PWD/.venv/bin/python" -c 'import os, nvidia.cublas, nvidia.cudnn; print(":".join(os.path.join(m.__path__[0], "lib") for m in (nvidia.cublas, nvidia.cudnn)))')"
export LD_LIBRARY_PATH="$NV${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" HF_HUB_OFFLINE=1
exec "$PWD/.venv/bin/python" -W ignore -m app.worker
