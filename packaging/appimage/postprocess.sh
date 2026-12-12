#!/usr/bin/env bash
# Run after electron-builder: gives the AppImage its update information and AppStream metadata and writes the
# .zsync file next to it. electron-builder embeds neither, so Gear Lever, AppImageLauncher and appimageupdatetool
# could not update it and software centers had nothing to show.
#
#   packaging/appimage/postprocess.sh dist/WE-Manager-0.9.11.AppImage
#
# Needs appimagetool (APPIMAGETOOL=path, default: from PATH) and zsyncmake. appstreamcli is used when it is there.
# Replaces the given file; WE-Manager-<version>.AppImage.zsync appears beside it.
set -euo pipefail

appimage=${1:?usage: postprocess.sh <WE-Manager-x.y.z.AppImage>}
root=$(cd "$(dirname "$0")/../.." && pwd)
tool=${APPIMAGETOOL:-appimagetool}
slug=${GITHUB_REPOSITORY:-WallpaperEngineLover/we_manager}
update_info="gh-releases-zsync|${slug%%/*}|${slug#*/}|latest|WE-Manager-*.AppImage.zsync"
metainfo_id=io.github.WallpaperEngineLover.we_manager

command -v "$tool" >/dev/null || { echo "appimagetool not found (set APPIMAGETOOL)" >&2; exit 1; }
command -v zsyncmake >/dev/null || { echo "zsyncmake not found (package zsync)" >&2; exit 1; }
[ -f "$appimage" ] || { echo "$appimage not found" >&2; exit 1; }

appimage=$(realpath "$appimage")
name=$(basename "$appimage")
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

chmod +x "$appimage"
(cd "$work" && "$appimage" --appimage-extract >/dev/null)
dir=$work/squashfs-root

desktop=$(ls "$dir"/*.desktop)
desktop_name=$(basename "$desktop")
icon=$(sed -n 's/^Icon=//p' "$desktop" | head -n 1)

# electron-builder puts --no-sandbox into the menu entry; AppRun already adds it where user namespaces are missing
# (unshare -Ur true fails), so the entry would turn Chromium's sandbox off for everyone
sed -i 's|^Exec=AppRun --no-sandbox |Exec=AppRun |' "$desktop"
grep -q '^Exec=AppRun %U$' "$desktop" || { echo "unexpected Exec line in $desktop_name: $(grep '^Exec=' "$desktop")" >&2; exit 1; }

# appimagetool wants the icon in the AppDir root, electron-builder only leaves it under usr/share/icons
if [ ! -e "$dir/$icon.png" ]; then
    cp -L "$dir/.DirIcon" "$dir/$icon.png"
fi

metainfo=$dir/usr/share/metainfo/$metainfo_id.appdata.xml
install -d "$(dirname "$metainfo")"
# the Flatpak's second launcher (the wallpaper editor) has no desktop file in the AppImage
sed -e '/<launchable type="desktop-id">[^<]*\.Editor\.desktop<\/launchable>/d' \
    -e "s|<launchable type=\"desktop-id\">[^<]*</launchable>|<launchable type=\"desktop-id\">$desktop_name</launchable>|" \
    "$root/packaging/flatpak/$metainfo_id.metainfo.xml" > "$metainfo"
[ "$(grep -c '<launchable type="desktop-id">' "$metainfo")" = 1 ]
grep -q "<launchable type=\"desktop-id\">$desktop_name<" "$metainfo"

if command -v appstreamcli >/dev/null; then
    appstreamcli validate --no-net "$metainfo"
fi

mkdir "$work/out"
# appimagetool is itself an AppImage, runners have no FUSE; set only here, it would also make the checks below run the app
# the .zsync is written to the current directory
(cd "$work/out" && APPIMAGE_EXTRACT_AND_RUN=1 "$tool" --no-appstream -u "$update_info" "$dir" "$name")

got=$("$work/out/$name" --appimage-updateinformation)
if [ "$got" != "$update_info" ]; then
    echo "update information is '$got', expected '$update_info'" >&2
    exit 1
fi
[ -s "$work/out/$name.zsync" ] || { echo "no $name.zsync was written" >&2; exit 1; }
grep -aq "^Filename: $name\$" "$work/out/$name.zsync" || { echo "$name.zsync names another file" >&2; exit 1; }

mv -f "$work/out/$name" "$work/out/$name.zsync" "$(dirname "$appimage")/"
# electron-builder's update feed and block map describe the file before the repack
rm -f "$(dirname "$appimage")/latest-linux.yml" "$(dirname "$appimage")/$name.blockmap"
echo "$name: update information and metainfo added, $name.zsync written"
