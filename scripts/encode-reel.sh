#!/usr/bin/env bash
# Re-encode a vertical video for Instagram Reels: 1440x2560 (9:16), H.264 CRF 16 capped at 24 Mbit/s,
# AAC 320k, faststart. Keeps a 76 s reel around 200 MB, under Instagram's 300 MB limit.
#   scripts/encode-reel.sh <in.mp4> <out.mp4>
set -euo pipefail

if [ $# -ne 2 ]; then
  echo "usage: $0 <in.mp4> <out.mp4>" >&2
  exit 1
fi
command -v ffmpeg >/dev/null || { echo "ffmpeg not found" >&2; exit 1; }

ffmpeg -v error -y -i "$1" \
  -vf "scale=1440:2560:force_original_aspect_ratio=decrease:flags=lanczos,pad=1440:2560:(ow-iw)/2:(oh-ih)/2" \
  -c:v libx264 -crf 16 -maxrate 24M -bufsize 48M -preset medium -pix_fmt yuv420p \
  -c:a aac -b:a 320k -ar 48000 -movflags +faststart "$2"

size=$(wc -c < "$2" | tr -d ' ')
echo "$2: $((size / 1024 / 1024)) MB"
if [ "$size" -gt $((300 * 1024 * 1024)) ]; then
  echo "still over 300 MB: raise -crf or lower -maxrate" >&2
  exit 1
fi
