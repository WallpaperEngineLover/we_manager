#!/usr/bin/env bash
# Starts a finished AppImage on a private X server and requires that it opens its window and stays up.
#
#   packaging/appimage/smoke_test.sh dist/WE-Manager-0.9.11.AppImage [seconds to wait for the window, default 30]
#
# Needs Xvfb and xwininfo (apt: xvfb x11-utils). The app gets a home folder, runtime dir and temp dir of its own, no
# session bus and no Wayland socket, and runs through the AppImage's extract-and-run mode, so it works without FUSE.
set -euo pipefail

appimage=$(realpath "${1:?usage: smoke_test.sh <WE-Manager-x.y.z.AppImage> [seconds]}")
wait_for=${2:-30}
window_class=we-manager

work=$(mktemp -d)
xpid=
apid=
cleanup() {
    if [ -n "$apid" ]; then
        kill -- "-$apid" 2>/dev/null || true
        for _ in $(seq 1 30); do
            kill -0 -- "-$apid" 2>/dev/null || break
            sleep 0.1
        done
        kill -KILL -- "-$apid" 2>/dev/null || true
    fi
    [ -n "$xpid" ] && kill "$xpid" 2>/dev/null || true
    wait 2>/dev/null || true
    rm -rf "$work" 2>/dev/null || { sleep 1; rm -rf "$work" || true; }
}
trap cleanup EXIT

fail() {
    echo "smoke test failed: $1" >&2
    echo "--- app output (last 40 lines)" >&2
    tail -n 40 "$work/app.log" >&2 || true
    exit 1
}

mkdir -p "$work/home" "$work/tmp"
mkdir -m 700 "$work/run"

# abstract socket only: no file in /tmp/.X11-unix (read-only in some containers) and nothing for other users to connect to
Xvfb -displayfd 3 -screen 0 1280x800x24 -nolisten tcp -nolisten unix 3>"$work/display" 2>"$work/xvfb.log" &
xpid=$!
for _ in $(seq 1 50); do
    [ -s "$work/display" ] && break
    sleep 0.1
done
[ -s "$work/display" ] || { cat "$work/xvfb.log" >&2; echo "Xvfb did not start" >&2; exit 1; }
display=:$(head -n 1 "$work/display")

env -i PATH="$PATH" HOME="$work/home" TMPDIR="$work/tmp" XDG_RUNTIME_DIR="$work/run" DISPLAY="$display" \
    APPIMAGE_EXTRACT_AND_RUN=1 setsid "$appimage" > "$work/app.log" 2>&1 &
apid=$!

found=
for _ in $(seq 1 "$wait_for"); do
    kill -0 "$apid" 2>/dev/null || fail "the app exited before it showed a window"
    if DISPLAY=$display xwininfo -root -tree | grep -q "\"$window_class\""; then
        found=1
        break
    fi
    sleep 1
done
[ -n "$found" ] || fail "no window of class $window_class within ${wait_for}s"

sleep 3
kill -0 "$apid" 2>/dev/null || fail "the app exited right after it showed its window"
if grep -q "error while loading shared libraries" "$work/app.log"; then
    fail "a shared library is missing"
fi

echo "$(basename "$appimage"): window of class $window_class is up"
