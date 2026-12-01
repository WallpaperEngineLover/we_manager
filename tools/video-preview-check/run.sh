#!/bin/bash
# Plays a video through the same wallpaper:// range handler the app uses and seeks to 100 s.
# usage: run.sh <video file> ; needs xvfb-run, node_modules (electron) and npx esbuild
set -e
video=$(realpath "$1")
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
npx --yes esbuild "$repo/src/main/utils/rangeResponse.ts" --bundle --platform=node --format=cjs --outfile="$out/rangeResponse.cjs" --log-level=error
url="wallpaper://$(python3 -c 'import sys,urllib.parse as u; print("/".join(u.quote(p, safe="") for p in sys.argv[1].split("/")))' "$video")"
VT_ROOT=$(dirname "$video") VT_URL="$url" VT_RANGE_MODULE="$out/rangeResponse.cjs" \
  timeout 90 xvfb-run -a "$repo/node_modules/.bin/electron" --no-sandbox "$here/main.cjs" 2>&1 | grep '^PAGE' | grep -v canPlay
