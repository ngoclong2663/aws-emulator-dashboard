#!/usr/bin/env bash
# Start AWS Emulator in Docker, reachable only from this machine.
# Usage: ./run.sh [port]            (default 9297, runs in the foreground; Ctrl+C stops it)
#        DETACH=1 ./run.sh [port]   (runs in the background; stop it with `make emulator-stop`)
# Credentials, config and ca.pem are written to ~/.aws/emulator/<port>/ and removed on stop.
#
# The container also publishes BACKEND_PORT (default 8080): the Rust API container joins this
# container's network so it reaches the emulator at 127.0.0.1 (where its certificate is valid),
# and Docker can only publish ports on the container that owns the network.
set -euo pipefail
PORT="${1:-${EMULATOR_PORT:-9297}}"
BACKEND_PORT="${BACKEND_PORT:-8080}"
DETACH_FLAG=""
if [[ "${DETACH:-0}" == "1" ]]; then DETACH_FLAG="-d"; fi
mkdir -p "$HOME/.aws/emulator"
# shellcheck disable=SC2086 # DETACH_FLAG is empty or a single flag
exec docker run --rm $DETACH_FLAG --name "aws-emulator-$PORT" \
  --memory=2g --memory-swap=2g \
  -p "127.0.0.1:$PORT:$PORT" \
  -p "127.0.0.1:$BACKEND_PORT:$BACKEND_PORT" \
  -e HOME="$HOME" -v "$HOME/.aws/emulator:$HOME/.aws/emulator" \
  aws-emulator -p "$PORT" --telemetry off
