#!/usr/bin/env bash
# Build Linux installers for HyperAmp Live:
#   - .deb      via `tauri build --bundles deb`
#   - .AppImage via linuxdeploy (Tauri prepares the AppDir; linuxdeploy is run with
#               APPIMAGE_EXTRACT_AND_RUN=1 NO_STRIP=1 because FUSE execution of the bundled
#               linuxdeploy AppImage fails in this environment)
# Outputs land in $CARGO_TARGET_DIR/release/bundle/{deb,appimage}/ (i.e. <workspace>/.tools/tauri/...).
set -euo pipefail

PROJ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WS="$(cd "$PROJ/.." && pwd)"
# shellcheck disable=SC1091
source "$WS/.tools/env.sh"
# shellcheck disable=SC1091
source "$WS/.tools/tauri-env.sh"

cd "$PROJ"
echo "[bundle] building .deb …"
npx tauri build --bundles deb

echo "[bundle] preparing AppDir (Tauri's own linuxdeploy step is expected to fail here) …"
npx tauri build --bundles appimage >/dev/null 2>&1 || true

APPIMG_DIR="$CARGO_TARGET_DIR/release/bundle/appimage"
shopt -s nullglob
appdirs=("$APPIMG_DIR"/*.AppDir)
linuxdeploys=("$APPIMG_DIR"/tools/linuxdeploy-[0-9]*.AppImage)
APPDIR="${appdirs[0]:-}"
LINUXDEPLOY="${linuxdeploys[0]:-}"
if [ -z "$APPDIR" ] || [ -z "$LINUXDEPLOY" ]; then
  echo "[bundle] AppDir or linuxdeploy not found; skipping AppImage" >&2
  exit 1
fi
echo "[bundle] building .AppImage with $(basename "$LINUXDEPLOY") …"
(
  cd "$APPIMG_DIR"
  APPIMAGE_EXTRACT_AND_RUN=1 NO_STRIP=1 "$LINUXDEPLOY" --appdir "$(basename "$APPDIR")" --output appimage >/dev/null
)

echo "[bundle] artifacts:"
ls -la "$CARGO_TARGET_DIR/release/bundle/deb/"*.deb "$APPIMG_DIR"/*.AppImage
