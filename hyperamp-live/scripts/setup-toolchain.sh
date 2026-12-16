#!/usr/bin/env bash
# One-time (idempotent) developer setup for building HyperAmp Live (Tauri v2) on Linux.
#
#   bash hyperamp-live/scripts/setup-toolchain.sh
#
# What it provides:
#   - Rust: uses `cargo` from PATH if present, otherwise installs a minimal stable rustup
#     toolchain into <workspace>/.tools/tauri/rust (no sudo).
#   - WebKitGTK 4.1 / GTK 3 / libsoup 3 development files: uses the system's dev packages if
#     pkg-config finds them, otherwise downloads the Ubuntu/Debian -dev package closure with
#     `apt-get download` and extracts it into <workspace>/.tools/tauri/sysroot (no sudo).
#   - Writes <workspace>/.tools/tauri-env.sh, sourced by run-app.sh / bundle.sh.
#
# Nothing is installed system-wide; everything lives in <workspace>/.tools/tauri/, which is
# gitignored. Re-running the script is cheap: it reuses whatever is already set up.
set -euo pipefail

PROJ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WS="$(cd "$PROJ/.." && pwd)"
TOOLS="$WS/.tools/tauri"
RUST_DIR="$TOOLS/rust"
SYSROOT="$TOOLS/sysroot"
ENV_FILE="$WS/.tools/tauri-env.sh"

log() { printf '[setup] %s\n' "$*"; }
die() { printf '[setup] ERROR: %s\n' "$*" >&2; exit 1; }

mkdir -p "$TOOLS" "$WS/.tools"

# ------------------------------------------------------------------ host tools
for t in gcc pkg-config curl npm npx; do
  command -v "$t" >/dev/null 2>&1 || die "missing host tool '$t' (install build-essential, pkg-config, curl and Node.js 20+)"
done

# ------------------------------------------------------------------ 1. Rust
RUST_KIND="system"
if [ -x "$RUST_DIR/cargo/bin/cargo" ]; then
  RUST_KIND="local"
elif ! command -v cargo >/dev/null 2>&1; then
  RUST_KIND="local"
  log "Rust not found on PATH — installing a minimal stable toolchain into .tools/tauri/rust (rustup)…"
  mkdir -p "$RUST_DIR"
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | \
    RUSTUP_HOME="$RUST_DIR/rustup" CARGO_HOME="$RUST_DIR/cargo" \
    sh -s -- -y --profile minimal --default-toolchain stable --no-modify-path >/dev/null
  [ -x "$RUST_DIR/cargo/bin/cargo" ] || die "rustup install failed"
fi
if [ "$RUST_KIND" = "local" ]; then
  export RUSTUP_HOME="$RUST_DIR/rustup" CARGO_HOME="$RUST_DIR/cargo" PATH="$RUST_DIR/cargo/bin:$PATH"
fi
log "Rust: $(cargo --version 2>/dev/null || echo '??') ($RUST_KIND)"

# ------------------------------------------------------------------ 2. WebKitGTK / GTK dev files
SYSROOT_KIND="system"
if pkg-config --exists webkit2gtk-4.1 javascriptcoregtk-4.1 gtk+-3.0 libsoup-3.0 2>/dev/null; then
  log "WebKitGTK 4.1 / GTK 3 dev packages found on the system (pkg-config)"
else
  SYSROOT_KIND="local"
  command -v apt-get >/dev/null 2>&1 || die "WebKitGTK dev files are missing and apt-get is unavailable. Install libwebkit2gtk-4.1-dev libgtk-3-dev libsoup-3.0-dev libjavascriptcoregtk-4.1-dev libglib2.0-dev libxdo-dev librsvg2-dev libssl-dev libayatana-appindicator3-dev with your package manager, then re-run."
  command -v dpkg-deb >/dev/null 2>&1 || die "dpkg-deb not found"

  PKGS=(
    libwebkit2gtk-4.1-dev
    libjavascriptcoregtk-4.1-dev
    libgtk-3-dev
    libsoup-3.0-dev
    libglib2.0-dev
    libxdo-dev
    librsvg2-dev
    libssl-dev
    libayatana-appindicator3-dev
  )

  if [ ! -f "$SYSROOT/.complete" ]; then
    log "WebKitGTK dev files missing on the system — building a local sysroot, no sudo needed…"
    mkdir -p "$SYSROOT" "$TOOLS/debs"
    mapfile -t LIST < <(apt-get -s install "${PKGS[@]}" 2>/dev/null | awk '/^Inst /{print $2}' | sort -u)
    [ "${#LIST[@]}" -gt 0 ] || die "could not resolve the dev-package closure with apt-get"

    log "downloading ${#LIST[@]} packages (first run only)…"
    cd "$TOOLS/debs"
    MISSING=()
    for p in "${LIST[@]}"; do
      compgen -G "${p}_*.deb" >/dev/null || MISSING+=("$p")
    done
    if [ "${#MISSING[@]}" -gt 0 ]; then
      printf '%s\n' "${MISSING[@]}" | xargs -P 6 -n 20 apt-get download >/dev/null 2>"$TOOLS/download.err" || {
        log "batch download had errors, retrying individually (see .tools/tauri/download.err)"
        for p in "${MISSING[@]}"; do
          compgen -G "${p}_*.deb" >/dev/null || apt-get download "$p" >>"$TOOLS/download.err" 2>&1 || log "WARN failed to download $p"
        done
      }
    fi

    log "extracting…"
    for f in *.deb; do dpkg-deb -x "$f" "$SYSROOT"; done

    # The -dev debs ship unversioned .so symlinks (libgdk-3.so -> libgdk-3.so.0) whose versioned
    # targets live in the system runtime packages. Repoint dangling linker symlinks at the
    # system libraries so rust-lld can resolve -l<name>.
    fixed=0
    for l in "$SYSROOT"/usr/lib/x86_64-linux-gnu/*.so "$SYSROOT"/usr/lib/*.so; do
      [ -L "$l" ] || continue
      [ -e "$l" ] && continue
      t="$(basename "$(readlink "$l")")"
      d="$(dirname "$l")"
      sys="/usr${d#"$SYSROOT"/usr}"
      if [ -e "$sys/$t" ]; then
        ln -sfn "$sys/$t" "$l"
        fixed=$((fixed + 1))
      fi
    done
    touch "$SYSROOT/.complete"
    log "local sysroot ready ($fixed linker symlinks repointed at system runtime libraries)"
    cd "$PROJ"
  else
    log "local WebKitGTK sysroot already present"
  fi
fi

# ------------------------------------------------------------------ 3. env file
{
  echo "# Generated by hyperamp-live/scripts/setup-toolchain.sh"
  echo "# Use together with .tools/env.sh (ffmpeg/ffprobe + Chrome cache for HyperFrames):"
  echo "#   source $WS/.tools/env.sh && source $WS/.tools/tauri-env.sh"
  echo "export TAURI_TOOLS_DIR=\"$TOOLS\""
  echo "export CARGO_TARGET_DIR=\"$TOOLS/target\""
  if [ "$RUST_KIND" = "local" ]; then
    echo "export RUSTUP_HOME=\"$RUST_DIR/rustup\""
    echo "export CARGO_HOME=\"$RUST_DIR/cargo\""
    echo "export PATH=\"$RUST_DIR/cargo/bin:\$PATH\""
  fi
  if [ "$SYSROOT_KIND" = "local" ]; then
    echo "export PKG_CONFIG_PATH=\"$SYSROOT/usr/lib/x86_64-linux-gnu/pkgconfig:$SYSROOT/usr/lib/pkgconfig:$SYSROOT/usr/share/pkgconfig\${PKG_CONFIG_PATH:+:\$PKG_CONFIG_PATH}\""
    echo "export PKG_CONFIG_SYSROOT_DIR=\"$SYSROOT\""
    echo "export LIBRARY_PATH=\"$SYSROOT/usr/lib/x86_64-linux-gnu\${LIBRARY_PATH:+:\$LIBRARY_PATH}\""
  fi
} > "$ENV_FILE"
log "wrote $ENV_FILE"

# ------------------------------------------------------------------ 4. npm dev dependencies (Tauri CLI)
if [ ! -x "$PROJ/node_modules/.bin/tauri" ]; then
  log "installing npm dev dependencies (Tauri CLI)…"
  (cd "$PROJ" && npm install --no-fund --no-audit >/dev/null)
fi

# ------------------------------------------------------------------ 5. sanity check
(
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  pkg-config --exists webkit2gtk-4.1 || { echo "[setup] ERROR: pkg-config cannot find webkit2gtk-4.1" >&2; exit 1; }
  cargo --version >/dev/null || { echo "[setup] ERROR: cargo is not working" >&2; exit 1; }
)
log "toolchain ready: $( [ "$RUST_KIND" = local ] && echo "workspace-local Rust" || echo "system Rust" ), $( [ "$SYSROOT_KIND" = local ] && echo "local WebKitGTK dev sysroot" || echo "system WebKitGTK dev packages" )"
log "next: bash \"$PROJ/scripts/run-app.sh\""
