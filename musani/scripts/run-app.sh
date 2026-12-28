#!/usr/bin/env bash
# Build (incrementally) and launch Musani with the workspace-local toolchain.
#   bash scripts/run-app.sh            build if needed + run
#   bash scripts/run-app.sh --no-build just run the existing binary
#   bash scripts/run-app.sh --bundle   build .deb + .AppImage installers
#   bash scripts/run-app.sh --debug    enable frame/render diagnostics on stdout
set -euo pipefail

PROJ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WS="$(cd "$PROJ/.." && pwd)"

if [ ! -f "$WS/.tools/tauri-env.sh" ]; then
  echo "[run-app] Tauri toolchain not set up yet — running scripts/setup-toolchain.sh (one-time)…"
  bash "$PROJ/scripts/setup-toolchain.sh"
fi
# shellcheck disable=SC1091
source "$WS/.tools/tauri-env.sh"

# Desktop double-clicks run without nvm's shell init, so node/npx may be missing
# from PATH. Fall back to any nvm-installed Node before building.
if ! command -v node >/dev/null 2>&1; then
  for d in "$HOME/.config/nvm/versions/node"/*/bin "$HOME/.nvm/versions/node"/*/bin; do
    if [ -x "$d/node" ]; then
      export PATH="$d:$PATH"
      break
    fi
  done
fi
if ! command -v node >/dev/null 2>&1; then
  echo "[run-app] node not found on PATH (looked in ~/.config/nvm and ~/.nvm)" >&2
  exit 127
fi

BUILD=1
BUNDLE=0
DEBUG=0
for arg in "$@"; do
  case "$arg" in
    --no-build) BUILD=0 ;;
    --bundle) BUNDLE=1 ;;
    --debug) DEBUG=1 ;;
    -h|--help) sed -n '2,7p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $arg" >&2; exit 1 ;;
  esac
done
if [ "$BUNDLE" = 1 ]; then
  exec bash "$PROJ/scripts/bundle.sh"
fi

cd "$PROJ"
BIN="$CARGO_TARGET_DIR/release/musani"

if [ "$BUILD" = 1 ]; then
  # Tauri embeds `live/` at compile time through the `generate_context!` macro. Cargo
  # does not always notice when `sync-live.mjs` recreates those frontend files, so an
  # incremental build can exit 0 while still bundling the previous UI. Touching main.rs
  # forces the crate (and the asset embedding step) to rerun on every requested build.
  touch src-tauri/src/main.rs
  npx tauri build --no-bundle
fi
if [ ! -x "$BIN" ]; then
  echo "[run-app] binary not found ($BIN) — run without --no-build first" >&2
  exit 1
fi

if [ "$DEBUG" = 1 ]; then
  export MUSANI_DEBUG_FRAMES=1 MUSANI_DEBUG_RENDER=1
fi

# Limit glibc malloc arenas for WebKitGTK's worker threads (they otherwise each grow
# their own arena, inflating WebKitWebProcess RSS over time). Must be set before exec.
export MALLOC_ARENA_MAX="${MALLOC_ARENA_MAX:-2}"

exec "$BIN"
