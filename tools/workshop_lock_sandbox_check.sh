#!/bin/bash
# workshop_lock_sandbox_check.sh [folder]... - does the workshop folder lock work where your Steam and we_manager really live?
# Uses only coreutils (no app needed): in every folder it creates a scratch workshop (".wem-lock-check-<pid>", a dot name the app
# and Steam ignore), takes the owner's write bit off everything the way the app does, and then checks that adding, removing and
# renaming items is refused for you, for we_manager's Flatpak sandbox and for Flatpak Steam (when they are installed), and that
# unlocking brings everything back. A root-owned item (needs `sudo -n`) must be skipped without stopping the rest.
# Without arguments it tries the home folder, Flatpak Steam's data folder, /mnt, /media and /run/media/<you>. Pass the disk your
# library is on, e.g. /mnt/HolosFields/SteamLibrary/steamapps/workshop (a folder the lock is not on right now).
# Prints PASS/FAIL/SKIP/INFO lines, exit status 1 when something FAILed.
APP=${WEM_APP_ID:-io.github.WallpaperEngineLover.we_manager}
STEAM_FLATPAK=${STEAM_FLATPAK_ID:-com.valvesoftware.Steam}
status=0
pass() { echo "PASS $1"; }
fail() { echo "FAIL $1"; status=1; }
skip() { echo "SKIP $1"; }
info() { echo "INFO $1"; }

if [ "$(id -u)" = 0 ]; then
    skip "running as root, which ignores mode bits: run it as the user Steam and we_manager run as"
    exit 0
fi

bases=("$@")
if [ ${#bases[@]} -eq 0 ]; then
    for b in "$HOME" "$HOME/.var/app/$STEAM_FLATPAK" /mnt /media "/run/media/$USER"; do [ -d "$b" ] && bases+=("$b"); done
fi

sandboxes=()
if command -v flatpak >/dev/null; then
    for id in "$APP" "$STEAM_FLATPAK"; do
        if flatpak info "$id" >/dev/null 2>&1; then sandboxes+=("$id"); info "Flatpak app $id is installed, its sandbox is checked too"; else skip "Flatpak app $id is not installed"; fi
    done
else
    skip "flatpak is not installed, only this shell is checked"
fi

in_sandbox() {  # <app id> <sh script>
    flatpak run --command=sh "$1" -c "$2" 2>/dev/null
}

check_base() {
    local base=$1 root content fstype id
    if [ ! -w "$base" ]; then skip "$base: not writable for you"; return; fi
    root=$base/.wem-lock-check-$$
    content=$root/content
    fstype=$(stat -f -c %T "$base" 2>/dev/null)
    info "$base is on a $fstype filesystem"
    mkdir -p "$content" || { fail "$base: could not create the scratch folder"; return; }
    for id in 111 222 333; do
        mkdir -p "$content/$id/assets"
        echo '{}' > "$content/$id/project.json"
        echo x > "$content/$id/assets/scene.pkg"
    done
    local rooted=0
    if sudo -n true 2>/dev/null && sudo mkdir -p "$content/999/assets" && sudo touch "$content/999/project.json"; then rooted=1; fi

    local failed=0 e
    while IFS= read -r -d '' e; do chmod u-w "$e" 2>/dev/null || failed=$((failed + 1)); done < <(find "$content" -print0)
    chmod u-w "$root" 2>/dev/null

    if [ -w "$content" ]; then
        fail "$base ($fstype): the folder is still writable after chmod, this filesystem ignores it. The app reports this and does not lock"
        cleanup_base "$root"
        return
    fi
    pass "$base ($fstype): chmod takes the write bit off ($failed entries refused)"
    if [ "$rooted" = 1 ]; then
        [ "$failed" -ge 1 ] && pass "$base: the root-owned item was refused and skipped, the rest is locked" || fail "$base: nothing was refused for the root-owned item"
    else
        skip "$base: no sudo -n, the root-owned item check was not made"
    fi

    if ! mkdir "$content/444" 2>/dev/null && ! rm -rf "$content/111" 2>/dev/null && [ -d "$content/111" ] \
        && ! mv "$content/222" "$content/.moved" 2>/dev/null && ! rm -f "$content/333/project.json" 2>/dev/null && [ -f "$content/333/project.json" ]; then
        pass "$base: adding, removing and renaming items is refused for you"
    else
        fail "$base: the locked folder can still be changed from this shell"
    fi
    local app
    for app in "${sandboxes[@]}"; do
        if in_sandbox "$app" "test -d '$content' || exit 2; ! mkdir '$content/444' && ! rm -rf '$content/111' && test -d '$content/111'"; then
            pass "$base: $app's sandbox is refused too"
        else
            local rc=$?
            if [ $rc = 2 ]; then skip "$base: $app's sandbox does not see this folder (no filesystem access there)"; else fail "$base: $app's sandbox can change the locked folder"; fi
        fi
    done

    while IFS= read -r -d '' e; do chmod u+w "$e" 2>/dev/null; done < <(find "$root" -print0)
    if mkdir "$content/444" && mv "$content/222" "$content/.moved" && rm -rf "$content/111" "$content/444"; then
        pass "$base: unlocking gives the folder back"
    else
        fail "$base: the folder is not writable after unlocking"
    fi
    cleanup_base "$root"
}

cleanup_base() {
    sudo -n chmod -R u+w "$1" 2>/dev/null
    chmod -R u+w "$1" 2>/dev/null
    rm -rf "$1" 2>/dev/null || sudo -n rm -rf "$1" 2>/dev/null
    [ -e "$1" ] && info "could not remove $1, delete it by hand (sudo rm -rf)"
}

trap 'for b in "${bases[@]}"; do [ -e "$b/.wem-lock-check-$$" ] && cleanup_base "$b/.wem-lock-check-$$"; done' EXIT
for b in "${bases[@]}"; do check_base "$b"; done
exit $status
