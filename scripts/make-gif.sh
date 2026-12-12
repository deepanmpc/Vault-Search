#!/usr/bin/env bash
# Convert the recorded walkthrough (webm) to an optimised GIF and an MP4.
# Needs ffmpeg:  brew install ffmpeg   (macOS)  |  sudo apt install ffmpeg (Debian/Ubuntu)
# Usage: bash scripts/make-gif.sh [docs/screenshots/demo.webm]
set -euo pipefail

SRC="${1:-docs/screenshots/demo.webm}"
OUT_DIR="$(dirname "$SRC")"
GIF="$OUT_DIR/demo.gif"
MP4="$OUT_DIR/demo.mp4"
PALETTE="$(mktemp -t vault-pal).png"

if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "make-gif: ffmpeg not found. Install it first:" >&2
  echo "  brew install ffmpeg        # macOS" >&2
  echo "  sudo apt install ffmpeg    # Debian / Ubuntu" >&2
  exit 1
fi

if [ ! -f "$SRC" ]; then
  echo "make-gif: source not found: $SRC" >&2
  exit 1
fi

# 960px wide, 10 fps. Two passes with a palette keep text readable and small.
FILTER="fps=10,scale=960:-1:flags=lanczos"

ffmpeg -y -i "$SRC" -vf "$FILTER,palettegen=stats_mode=diff" "$PALETTE" 2>/dev/null
ffmpeg -y -i "$SRC" -i "$PALETTE" -lavfi "$FILTER [x]; [x][1:v] paletteuse=dither=bayer:bayer_scale=5" "$GIF" 2>/dev/null

# MP4 for YouTube (unlisted) and for people who prefer video.
ffmpeg -y -i "$SRC" -c:v libx264 -pix_fmt yuv420p -movflags +faststart "$MP4" 2>/dev/null

rm -f "$PALETTE"

GIF_KB=$(( $(stat -f%z "$GIF" 2>/dev/null || stat -c%s "$GIF") / 1024 ))
MP4_KB=$(( $(stat -f%z "$MP4" 2>/dev/null || stat -c%s "$MP4") / 1024 ))
echo "make-gif: wrote $GIF (${GIF_KB} KB)"
echo "make-gif: wrote $MP4 (${MP4_KB} KB)"

if [ "$GIF_KB" -gt 10240 ]; then
  echo "make-gif: WARNING gif is over 10 MB. Shorten the walkthrough or lower the fps." >&2
fi
