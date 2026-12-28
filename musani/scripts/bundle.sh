#!/usr/bin/env bash
# Build Linux installers for Musani:
#   - .deb      via `tauri build --bundles deb`
#   - .AppImage via linuxdeploy (Tauri prepares the AppDir; linuxdeploy is run with
#               APPIMAGE_EXTRACT_AND_RUN=1 NO_STRIP=1 because FUSE execution of the bundled
#               linuxdeploy AppImage fails in this environment)
# Outputs land in $TARGET_DIR/release/bundle/{deb,appimage}/ — <workspace>/.tools/tauri/target
# when the workspace-local toolchain is set up, or musani/src-tauri/target on a
# system toolchain (e.g. CI runners with Rust + WebKitGTK -dev packages already installed).
set -euo pipefail

PROJ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WS="$(cd "$PROJ/.." && pwd)"
if [ -f "$WS/.tools/tauri-env.sh" ]; then
  # shellcheck disable=SC1091
  source "$WS/.tools/tauri-env.sh"
elif ! command -v cargo >/dev/null 2>&1 || \
     ! pkg-config --exists webkit2gtk-4.1 javascriptcoregtk-4.1 gtk+-3.0 libsoup-3.0 2>/dev/null; then
  echo "[bundle] Tauri toolchain not set up yet — running scripts/setup-toolchain.sh (one-time)…"
  bash "$PROJ/scripts/setup-toolchain.sh"
  # shellcheck disable=SC1091
  source "$WS/.tools/tauri-env.sh"
fi
TARGET_DIR="${CARGO_TARGET_DIR:-$PROJ/src-tauri/target}"

if ! command -v node >/dev/null 2>&1; then
  for d in "$HOME/.config/nvm/versions/node"/*/bin "$HOME/.nvm/versions/node"/*/bin; do
    if [ -x "$d/node" ]; then
      export PATH="$d:$PATH"
      break
    fi
  done
fi
if ! command -v node >/dev/null 2>&1; then
  echo "[bundle] node not found on PATH (looked in ~/.config/nvm and ~/.nvm)" >&2
  exit 127
fi

cd "$PROJ"
echo "[bundle] building .deb …"
npx tauri build --bundles deb

echo "[bundle] preparing AppDir (Tauri's own linuxdeploy step is expected to fail here) …"
# Start from a clean AppDir/AppImage so stale desktop files from older app names cannot
# hijack the output filename (linuxdeploy reads Name/Exec from the first .desktop file).
rm -rf "$TARGET_DIR/release/bundle/appimage"/*.AppDir "$TARGET_DIR/release/bundle/appimage"/*.AppImage
rm -rf "$TARGET_DIR/release/bundle/appimage_deb"
npx tauri build --bundles appimage >/dev/null 2>&1 || true

APPIMG_DIR="$TARGET_DIR/release/bundle/appimage"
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
ls -la "$TARGET_DIR/release/bundle/deb/"*.deb "$APPIMG_DIR"/*.AppImage
