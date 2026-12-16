#!/usr/bin/env bash
# Build (incrementally) and launch HyperAmp Live with the workspace-local toolchain.
#   bash scripts/run-app.sh            build if needed + run
#   bash scripts/run-app.sh --no-build just run the existing binary
#   bash scripts/run-app.sh --bundle   build .deb + .AppImage installers
#   bash scripts/run-app.sh --debug    enable frame/render diagnostics on stdout
set -euo pipefail

PROJ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WS="$(cd "$PROJ/.." && pwd)"

# shellcheck disable=SC1091
source "$WS/.tools/env.sh"
# shellcheck disable=SC1091
source "$WS/.tools/tauri-env.sh"

BUILD=1
BUNDLE=0
DEBUG=0
for arg in "$@"; do
  case "$arg" in
    --no-build) BUILD=0 ;;
    --bundle) BUNDLE=1 ;;
    --debug) DEBUG=1 ;;
    -h|--help) sed -n '2,6p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $arg" >&2; exit 1 ;;
  esac
done

cd "$PROJ"
BIN="$CARGO_TARGET_DIR/release/hyperamp-live"

if [ "$BUNDLE" = 1 ]; then
  npx tauri build --bundles deb,appimage
  ls -la "$CARGO_TARGET_DIR/release/bundle/deb/"*.deb "$CARGO_TARGET_DIR/release/bundle/appimage/"*.AppImage 2>/dev/null || true
  exit 0
fi

if [ "$BUILD" = 1 ]; then
  npx tauri build --no-bundle
fi

if [ "$DEBUG" = 1 ]; then
  export HYPERAMP_DEBUG_FRAMES=1 HYPERAMP_DEBUG_RENDER=1
fi

exec "$BIN"
