#!/usr/bin/env bash
# Start AWS Emulator in Docker, reachable only from this machine.
# Usage: ./run.sh [port]   (default 9297)
# Credentials, config and ca.pem are written to ~/.aws/emulator/<port>/ and removed on stop.
set -euo pipefail
PORT="${1:-${EMULATOR_PORT:-9297}}"
mkdir -p "$HOME/.aws/emulator"
exec docker run --rm --name "aws-emulator-$PORT" \
  --memory=2g --memory-swap=2g \
  -p "127.0.0.1:$PORT:$PORT" \
  -e HOME="$HOME" -v "$HOME/.aws/emulator:$HOME/.aws/emulator" \
  aws-emulator -p "$PORT" --telemetry off
