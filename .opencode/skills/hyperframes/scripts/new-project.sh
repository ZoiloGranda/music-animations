#!/usr/bin/env bash
# Scaffold a ready-to-render, audio-reactive HyperFrames project ("HyperAmp" style).
#
#   bash new-project.sh <name> [options]
#
# Options:
#   --audio <file>        audio file to visualise (mp3, wav, m4a, flac, ogg, ...).
#                         Omit to synthesize the 16 s "Neon Circuit" demo loop.
#   --title "<text>"      display title (default: project name, uppercased)
#   --subtitle "<text>"   marquee subtitle (default: "VISUALIZER")
#   --duration <sec>      use only the first N seconds of the audio
#   --fps <n>             frame rate baked into data + composition (default: 30)
#   --workspace <dir>     workspace root (default: music-animations folder)
#
# Result: <workspace>/<name>/ containing index.html, assets/ (music, fonts, GSAP,
# viz-data.js), hyperframes.json, package.json, meta.json, AGENTS.md, CLAUDE.md.
# Audio is decoded/analysed by scripts/analyze-audio.mjs (needs ffmpeg; setup-env.sh
# installs static binaries into <workspace>/.tools when the system has none).

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKILL_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

usage() {
  sed -n '2,20p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
  exit "${1:-1}"
}

NAME=""
AUDIO=""
TITLE=""
SUBTITLE=""
DURATION=""
FPS="30"
WORKSPACE=""

while [ $# -gt 0 ]; do
  case "$1" in
    --audio)     AUDIO="${2:-}"; shift 2 ;;
    --audio=*)   AUDIO="${1#*=}"; shift ;;
    --title)     TITLE="${2:-}"; shift 2 ;;
    --title=*)   TITLE="${1#*=}"; shift ;;
    --subtitle)  SUBTITLE="${2:-}"; shift 2 ;;
    --subtitle=*) SUBTITLE="${1#*=}"; shift ;;
    --duration)  DURATION="${2:-}"; shift 2 ;;
    --duration=*) DURATION="${1#*=}"; shift ;;
    --fps)       FPS="${2:-}"; shift 2 ;;
    --fps=*)     FPS="${1#*=}"; shift ;;
    --workspace) WORKSPACE="${2:-}"; shift 2 ;;
    --workspace=*) WORKSPACE="${1#*=}"; shift ;;
    -h|--help)   usage 0 ;;
    -*)          echo "Unknown option: $1" >&2; usage 1 ;;
    *)
      if [ -z "$NAME" ]; then NAME="$1"; shift
      else echo "Unexpected argument: $1" >&2; usage 1
      fi ;;
  esac
done

[ -n "$NAME" ] || usage 1
case "$NAME" in
  *[!A-Za-z0-9_-]*|.*) echo "Invalid project name '$NAME' (use letters, digits, '-' or '_')." >&2; exit 1 ;;
esac
if ! [[ "$FPS" =~ ^[0-9]+$ ]] || [ "$FPS" -lt 1 ] || [ "$FPS" -gt 120 ]; then
  echo "Invalid --fps '$FPS'" >&2; exit 1
fi
if [ -n "$DURATION" ] && ! [[ "$DURATION" =~ ^[0-9]+([.][0-9]+)?$ ]]; then
  echo "Invalid --duration '$DURATION'" >&2; exit 1
fi

ROOT="${WORKSPACE:-${HYPERFRAMES_SKILL_WORKSPACE:-$(cd "$SKILL_DIR/../../.." && pwd)}}"
mkdir -p "$ROOT"
ROOT="$(cd "$ROOT" && pwd)"
PROJ="$ROOT/$NAME"

if [ -d "$PROJ" ] && [ -n "$(ls -A "$PROJ" 2>/dev/null)" ]; then
  echo "Project folder already exists and is not empty: $PROJ" >&2
  exit 1
fi

if [ -n "$TITLE" ]; then :; else
  TITLE="$(printf '%s' "$NAME" | tr '_-' '  ' | tr '[:lower:]' '[:upper:]')"
fi
SUBTITLE="${SUBTITLE:-VISUALIZER}"

# ---------------------------------------------------------------- toolchain
bash "$SCRIPT_DIR/setup-env.sh" "$ROOT" >/dev/null
# shellcheck disable=SC1091
source "$ROOT/.tools/env.sh"

# ---------------------------------------------------------------- skeleton
mkdir -p "$PROJ/assets/fonts" "$PROJ/assets/vendor" "$PROJ/assets/music" "$PROJ/renders" "$PROJ/compositions"
cp "$SKILL_DIR/assets/skeleton/hyperframes.json" "$PROJ/hyperframes.json"
cp "$SKILL_DIR/assets/skeleton/AGENTS.md" "$PROJ/AGENTS.md"
cp "$SKILL_DIR/assets/skeleton/CLAUDE.md" "$PROJ/CLAUDE.md"
sed "s/__NAME__/$NAME/g" "$SKILL_DIR/assets/skeleton/package.json" > "$PROJ/package.json"
NAME="$NAME" node -e '
const fs = require("fs");
const meta = { id: process.env.NAME, name: process.env.NAME, createdAt: new Date().toISOString() };
fs.writeFileSync(process.argv[1], JSON.stringify(meta, null, 2) + "\n");
' "$PROJ/meta.json"
cp "$SKILL_DIR/assets/fonts/"* "$PROJ/assets/fonts/"
cp "$SKILL_DIR/assets/vendor/gsap.min.js" "$PROJ/assets/vendor/gsap.min.js"

# ---------------------------------------------------------------- audio + analysis
if [ -n "$AUDIO" ]; then
  if [ ! -f "$AUDIO" ]; then echo "Audio file not found: $AUDIO" >&2; exit 1; fi
  EXT="$(printf '%s' "${AUDIO##*.}" | tr '[:upper:]' '[:lower:]')"
  TRACK="$PROJ/assets/music/track.$EXT"
  cp "$AUDIO" "$TRACK"
  echo "[new-project] audio: $AUDIO → assets/music/track.$EXT"
else
  TRACK="$PROJ/assets/music/neon-circuit.wav"
  echo "[new-project] no --audio given: synthesizing the 16 s demo loop (Neon Circuit)…"
  node "$SCRIPT_DIR/make-synth-track.mjs" "$TRACK" >/dev/null
fi

AUDIO_DUR="$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$TRACK" | head -1 | tr -d '[:space:]')"
if [ -z "$AUDIO_DUR" ]; then echo "Could not read the audio duration of $TRACK" >&2; exit 1; fi
DUR="$(node -e '
const audio = Number(process.argv[1]);
const want = process.argv[2] ? Number(process.argv[2]) : audio;
console.log(Math.round(Math.min(audio, want) * 100) / 100);
' "$AUDIO_DUR" "$DURATION")"
if [ -n "$DURATION" ] && node -e 'process.exit(Number(process.argv[1]) > Number(process.argv[2]) + 0.01 ? 0 : 1)' "$DURATION" "$AUDIO_DUR"; then
  echo "[new-project] note: requested ${DURATION}s but the audio is ${AUDIO_DUR}s; using ${DUR}s."
fi

echo "[new-project] analysing audio (fps=$FPS, bars=28, duration=${DUR}s)…"
node "$SCRIPT_DIR/analyze-audio.mjs" "$TRACK" \
  --out "$PROJ/assets/viz-data.js" \
  --duration "$DUR" \
  --fps "$FPS" \
  --bars 28

# ---------------------------------------------------------------- composition
TEMPLATE="$SKILL_DIR/assets/templates/hyperamp.html" \
OUT="$PROJ/index.html" \
T_TITLE="$TITLE" \
T_SUBTITLE="$SUBTITLE" \
T_DURATION="$DUR" \
T_AUDIO_SRC="./assets/music/$(basename "$TRACK")" \
T_FPS="$FPS" \
T_BARS="28" \
node -e '
const fs = require("fs");
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
let s = fs.readFileSync(process.env.TEMPLATE, "utf8");
const map = {
  "{{TITLE}}": esc(process.env.T_TITLE),
  "{{SUBTITLE}}": esc(process.env.T_SUBTITLE),
  "{{DURATION}}": process.env.T_DURATION,
  "{{AUDIO_SRC}}": process.env.T_AUDIO_SRC,
  "{{FPS}}": process.env.T_FPS,
  "{{BARS}}": process.env.T_BARS,
};
for (const [k, v] of Object.entries(map)) s = s.split(k).join(v);
if (/\{\{[A-Z_]+\}\}/.test(s)) { console.error("Unreplaced template token in template"); process.exit(1); }
fs.writeFileSync(process.env.OUT, s);
'

# keep a copy of the local skill pointer inside the project so later sessions find it
cat > "$PROJ/README.md" <<EOF
# $NAME

Audio-reactive HyperFrames visualizer.

- Edit the look/animation in \`index.html\`.
- Analysis data lives in \`assets/viz-data.js\` (regenerate with the \`hyperframes\` skill's \`analyze-audio.mjs\`).
- Music: \`$(basename "$TRACK")\` (\`${DUR}s\`, analysed at ${FPS} fps).

\`\`\`bash
source "$ROOT/.tools/env.sh"
npx --yes hyperframes@0.10.46 check
npx --yes hyperframes@0.10.46 snapshot --at 1,4,8 --no-end -o .hyperframes/snaps
npx --yes hyperframes@0.10.46 render --output renders/$NAME.mp4
\`\`\`
EOF

echo ""
echo "[new-project] Created $PROJ"
echo "  title   : $TITLE ($SUBTITLE)"
echo "  track   : assets/music/$(basename "$TRACK") · ${DUR}s · ${FPS} fps"
echo "Next steps:"
echo "  source \"$ROOT/.tools/env.sh\""
echo "  cd \"$PROJ\""
echo "  npx --yes hyperframes@0.10.46 check"
echo "  npx --yes hyperframes@0.10.46 snapshot --at 1,4,8 --no-end -o .hyperframes/snaps"
echo "  npx --yes hyperframes@0.10.46 render --output renders/$NAME.mp4"
