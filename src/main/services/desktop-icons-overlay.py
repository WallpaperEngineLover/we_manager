#!/usr/bin/env python3
"""
Desktop icons overlay for we_manager.

Draws the icons of KDE's Folder View on a transparent layer-shell surface (LAYER_BOTTOM) above the
linux-wallpaperengine wallpaper, which would otherwise cover them. The surface takes no input (empty
wl_region), clicks go to the desktop underneath.

Launch with: LD_PRELOAD=<libgtk4-layer-shell.so.0> GDK_BACKEND=wayland python3 this.py [CONNECTOR]
A connector GDK does not name (HDMI-1 against HDMI-A-1) is matched by the output's position and size from kscreen-doctor.
Exit codes: 2 a Python module or typelib is missing, 3 no layer-shell, 4 no monitor, 5 monitors plugged or unplugged
(the caller starts the overlays again, one per monitor)
When we_manager goes away (quit, crash, kill: the stdin pipe closes) the overlay keeps drawing as long as an engine
still runs, the engines outlive the app (WEM_OVERLAY_AFTER_QUIT=0: it quits with the app). Monitors plugged or unplugged
after that start it again in place (WEM_OVERLAY_ORPHANED=1), a missing monitor is waited for. A new overlay stops the one an
earlier run left on its screen, and with WEM_OVERLAY_RUN set (we_manager started it) the ones on every other screen too
"""

import configparser
import fnmatch
import json
import locale
import math
import os
import re
import shutil
import signal
import stat
import subprocess
import sys
import time
import urllib.parse

try:
    import cairo
    import gi
    gi.require_version('Gtk4LayerShell', '1.0')
    gi.require_version('Gtk', '4.0')
    gi.require_version('Pango', '1.0')
    from gi.repository import Gtk4LayerShell, Gtk, Gdk, Gio, GLib, Pango
except (ImportError, ValueError) as e:
    print(f'missing: {e}', file=sys.stderr)
    sys.exit(2)

CONFIG_HOME = os.environ.get('XDG_CONFIG_HOME', '')
if not os.path.isabs(CONFIG_HOME):
    CONFIG_HOME = os.path.expanduser('~/.config')
APPLETSRC = os.path.join(CONFIG_HOME, 'plasma-org.kde.plasma.desktop-appletsrc')

FOLDER_PLUGIN = 'org.kde.plasma.folder'
# the "Desktop" layout, which shows widgets but no files
PLAIN_PLUGIN = 'org.kde.desktopcontainment'

# KDirModel's columns, what Folder View's sortMode holds
SORT_MANUAL, SORT_NAME, SORT_SIZE, SORT_DATE, SORT_TYPE = '-1', '0', '1', '2', '6'

ICON_SIZES = [22, 32, 48, 64, 96, 128, 256]
SMALL_SPACING = 4
SMALL_ICON = 16
EXIT_MONITORS_CHANGED = 5
IDLE_POLL_MS = 150
FAILED_POLL_MS = 1000
RETRY_LIMIT = 5
ACTIVE_POLL_MS = 16
ACTIVE_QUIET_TICKS = 90
DEBUG = os.environ.get('WEM_OVERLAY_DEBUG') == '1'
AFTER_QUIT = os.environ.get('WEM_OVERLAY_AFTER_QUIT') != '0'
RUN = os.environ.get('WEM_OVERLAY_RUN', '')
ORPHANED = os.environ.get('WEM_OVERLAY_ORPHANED') == '1'
PID_FILE_PREFIX = 'we-manager-desktop-icons-'
ENGINE_COMMAND = re.compile(r'^((/[^ ]*/)?(ba|da)?sh )?(/[^ ]*/)?linux-wallpaperengine(\.bin)?( |$)')


def trace(*parts):
    if DEBUG:
        try:
            print('[overlay]', *parts, file=sys.stderr, flush=True)
        except OSError:
            pass


def is_engine(pid):
    """An engine of this user, same rule as we_manager's isLweCommandLine: the program itself is
    linux-wallpaperengine[.bin], maybe through a shell"""
    try:
        if os.stat(f'/proc/{pid}').st_uid != os.getuid():
            return False
        with open(f'/proc/{pid}/cmdline', 'rb') as f:
            raw = f.read()
    except OSError:
        return False
    return bool(ENGINE_COMMAND.match(raw.rstrip(b'\0').replace(b'\0', b' ').decode('utf-8', 'replace')))


last_engine = None


def engine_running():
    global last_engine
    if last_engine is None or not is_engine(last_engine):
        last_engine = next((pid for pid in os.listdir('/proc') if pid.isdigit() and is_engine(pid)), None)
    return last_engine is not None


def pid_file(connector):
    runtime = os.environ.get('XDG_RUNTIME_DIR') or f'/run/user/{os.getuid()}'
    name = re.sub(r'[^A-Za-z0-9_.-]', '_', connector or 'default')
    return os.path.join(runtime, f'{PID_FILE_PREFIX}{name}.pid')


def overlay_of(path):
    """The overlay a pid file names and the we_manager run that started it, None when it is gone"""
    try:
        with open(path) as f:
            pid, _, run = f.read().strip().partition(' ')
        pid = int(pid)
        with open(f'/proc/{pid}/cmdline', 'rb') as f:
            if pid != os.getpid() and b'desktop-icons-overlay' in f.read():
                return pid, run
    except (OSError, ValueError):
        pass
    return None


def take_over_screen(path):
    """Stops what an earlier we_manager run left drawing: the overlay of this screen, and for an overlay we_manager
    started the ones on every other screen too (this run may have none for them). Notes this one"""
    folder = os.path.dirname(path)
    try:
        names = [name for name in os.listdir(folder) if name.startswith(PID_FILE_PREFIX) and name.endswith('.pid')]
    except OSError:
        names = []
    for name in names:
        other = os.path.join(folder, name)
        found = overlay_of(other)
        # one of this run is left alone, also when it took the pid of an overlay that died without its cleanup
        if found and not (RUN and found[1] == RUN) and (other == path or RUN):
            try:
                os.kill(found[0], signal.SIGTERM)
            except OSError:
                pass
    try:
        with open(path + '.tmp', 'w') as f:
            f.write(f'{os.getpid()} {RUN}')
        os.replace(path + '.tmp', path)
    except OSError:
        pass


def release_screen(path):
    try:
        with open(path) as f:
            if f.read().strip().partition(' ')[0] == str(os.getpid()):
                os.remove(path)
    except OSError:
        pass


def start_again():
    """Left drawing after we_manager quit, nobody else starts it again: the same process with the same arguments"""
    os.environ['WEM_OVERLAY_ORPHANED'] = '1'
    os.execv(sys.executable, [sys.executable, *sys.argv])


def wait_for_monitor(display):
    """Its monitor went away after we_manager quit: waits for the monitors to change while an engine runs"""
    loop = GLib.MainLoop()
    display.get_monitors().connect('items-changed', lambda *_: GLib.timeout_add(3000, start_again))
    GLib.timeout_add_seconds(1, lambda: engine_running() or loop.quit())
    loop.run()


def read_config(path):
    cp = configparser.RawConfigParser(strict=False, interpolation=None)
    cp.optionxform = str
    try:
        cp.read(path, encoding='utf-8')
    except (configparser.Error, OSError, UnicodeDecodeError):
        pass
    return cp


def kreadconfig(file, group, key):
    for tool in ('kreadconfig6', 'kreadconfig5'):
        exe = shutil.which(tool)
        if not exe:
            continue
        try:
            out = subprocess.run([exe, '--file', file, '--group', group, '--key', key],
                                 capture_output=True, text=True, timeout=3)
        except (OSError, subprocess.SubprocessError):
            continue
        if out.returncode == 0:
            return out.stdout.strip()
    return ''


def folder_view_containments(cp, plugin=FOLDER_PLUGIN):
    found = []
    for section in cp.sections():
        parts = section.split('][')
        if len(parts) != 2 or parts[0] != 'Containments':
            continue
        if cp.get(section, 'plugin', fallback='') != plugin:
            continue
        general = section + '][General'
        found.append({
            'section': section,
            'screen': cp.getint(section, 'lastScreen', fallback=0),
            'activity': cp.get(section, 'activityId', fallback=''),
            'general': dict(cp.items(general)) if cp.has_section(general) else {},
        })
    found.sort(key=lambda c: c['screen'])
    return found


def folder_view_for(cp, screen_index):
    found = folder_view_containments(cp)
    for c in found:
        if c['screen'] == screen_index:
            return c
    if any(c['screen'] == screen_index for c in folder_view_containments(cp, PLAIN_PLUGIN)):
        return {'screen': screen_index, 'activity': '', 'general': {}, 'plain': True}
    return found[0] if found else {'screen': screen_index, 'activity': '', 'general': {}}


FLOATING_GAP = 16


plasma_proxies = {}


def px(value):
    """Qt rounds halves up, Python's round() to even"""
    return math.floor(float(value) + 0.5)


def plasma_eval(script, timeout_ms=3000, start_plasma=True):
    """Output lines of a plasmashell script, None when Plasma doesn't answer; the polling calls leave a plasmashell that
    isn't running alone"""
    try:
        proxy = plasma_proxies.get(start_plasma)
        if proxy is None:
            proxy_flags = Gio.DBusProxyFlags.DO_NOT_LOAD_PROPERTIES
            if not start_plasma:
                proxy_flags |= Gio.DBusProxyFlags.DO_NOT_AUTO_START
            proxy = Gio.DBusProxy.new_for_bus_sync(Gio.BusType.SESSION, proxy_flags, None, 'org.kde.plasmashell',
                                                   '/PlasmaShell', 'org.kde.PlasmaShell', None)
            plasma_proxies[start_plasma] = proxy
        flags = Gio.DBusCallFlags.NONE if start_plasma else Gio.DBusCallFlags.NO_AUTO_START
        reply = proxy.call_sync('evaluateScript', GLib.Variant('(s)', (script,)), flags, timeout_ms, None)
        return [line for line in reply.unpack()[0].split('\n') if line]
    except GLib.Error:
        plasma_proxies.pop(start_plasma, None)
        return None


def plasma_layout(geo, fallback, live):
    """Plasma's screen number for a monitor geometry (its numbering is not GDK's monitor order), the space its panels
    take from each edge, (left, top, right, bottom), and how many screens Plasma has; None for the space when Plasma
    doesn't answer, `live` (GDK's monitor count) for the screens. Plasma numbers its live screens 0 to count - 1, a
    desktop left over from a screen that is gone keeps a higher number and can report the same geometry; GDK's count
    is only the fallback, it also lists both outputs of a mirrored pair"""
    script = ('print("S " + screenCount + "\\n"); '
              'for (var i = 0; i < desktops().length; i++) { var d = desktops()[i]; var g = screenGeometry(d.screen); '
              'print("D " + d.screen + " " + g.left + " " + g.top + " " + g.width + " " + g.height + "\\n"); } '
              'for (var i = 0; i < panels().length; i++) { var p = panels()[i]; '
              'print("P " + p.screen + " " + p.location + " " + p.height + " " + p.floating + " " + p.hiding + "\\n"); }')
    answer = plasma_eval(script)
    if answer is None:
        return fallback, None, live
    lines = [line.split() for line in answer]
    reserved = {'left': 0, 'top': 0, 'right': 0, 'bottom': 0}
    try:
        counts = [int(parts[1]) for parts in lines if len(parts) == 2 and parts[0] == 'S']
        if counts and counts[0] > 0:
            live = counts[0]
        matches = sorted(int(parts[1]) for parts in lines if len(parts) == 6 and parts[0] == 'D'
                         and tuple(int(v) for v in parts[2:]) == (geo.x, geo.y, geo.width, geo.height))
        if not matches:
            return fallback, None, live
        screen = ([s for s in matches if 0 <= s < live] or matches)[0]
        trace('plasma desktops', [' '.join(parts) for parts in lines if parts[:1] == ['D']], 'picked', screen)
        for parts in lines:
            if len(parts) == 6 and parts[0] == 'P' and int(parts[1]) == screen and parts[2] in reserved and parts[5] == 'none':
                reserved[parts[2]] += int(parts[3]) + (FLOATING_GAP if parts[4] == 'true' else 0)
    except ValueError:
        return fallback, None, live
    return screen, (reserved['left'], reserved['top'], reserved['right'], reserved['bottom']), live


def plasma_icon_widgets(screen):
    """The Icon widgets (org.kde.plasma.icon: a file, folder or launcher dropped on the desktop) of a Plasma screen, which
    Folder View doesn't list: [(id, x, y, width, height, .desktop file Plasma keeps for it, url), ...], None when Plasma
    doesn't answer"""
    script = ('for (var i = 0; i < desktops().length; i++) { var d = desktops()[i]; '
              'for (var j = 0; j < d.widgetIds.length; j++) { var w = d.widgetById(d.widgetIds[j]); '
              'if (w.type != "org.kde.plasma.icon") continue; var g = w.geometry; '
              'print("W\\t" + d.screen + "\\t" + w.id + "\\t" + g.x + "\\t" + g.y + "\\t" + g.width + "\\t" + g.height + "\\t" '
              '+ w.readConfig("localPath", "") + "\\t" + w.readConfig("url", "") + "\\n"); } }')
    answer = plasma_eval(script)
    if answer is None:
        return None
    found = []
    for line in answer:
        parts = line.split('\t')
        if len(parts) != 9 or parts[0] != 'W':
            continue
        try:
            if int(parts[1]) != screen:
                continue
            x, y, w, h = (px(v) for v in parts[3:7])
        except (ValueError, OverflowError):
            continue
        found.append((parts[2], x, y, w, h, parts[7], parts[8]))
    return found


def plasma_widget_geometry(screen, timeout_ms=500):
    """{id: (x, y, width, height)} of the Icon widgets of a Plasma screen, the part of plasma_icon_widgets that changes
    while one is dragged and a lot cheaper to ask for; None when Plasma doesn't answer"""
    script = (f'for (var i = 0; i < desktops().length; i++) {{ var d = desktops()[i]; if (d.screen != {int(screen)}) continue; '
              'for (var j = 0; j < d.widgetIds.length; j++) { var w = d.widgetById(d.widgetIds[j]); '
              'if (w.type != "org.kde.plasma.icon") continue; var g = w.geometry; '
              'print(w.id + " " + g.x + " " + g.y + " " + g.width + " " + g.height + "\\n"); } }')
    answer = plasma_eval(script, timeout_ms, start_plasma=False)
    if answer is None:
        return None
    found = {}
    for line in answer:
        parts = line.split()
        if len(parts) != 5:
            continue
        try:
            found[parts[0]] = tuple(px(v) for v in parts[1:5])
        except (ValueError, OverflowError):
            continue
    return found


def widget_entry(local_path, url):
    path = urllib.parse.unquote(urllib.parse.urlparse(url).path) if url.startswith('file://') else ''
    label, icon = desktop_entry(local_path) if local_path and os.path.exists(local_path) else (None, None)
    name = os.path.basename(path.rstrip('/'))
    if icon:
        icons = [icon]
    else:
        icons = icon_for_path(path) if path else ['application-x-executable']
    return {'file': name, 'label': label or name or url, 'icon': icons, 'dir': bool(path) and os.path.isdir(path)}


def config_list(raw):
    """The entries of a KConfig list: the file escapes backslashes, and commas inside an entry have one before them"""
    escapes = {'s': ' ', 't': '\t', 'n': '\n', 'r': '\r'}
    text = re.sub(r'\\(.)', lambda m: escapes.get(m[1], m[1]), raw)
    entries = ['']
    characters = iter(text)
    for c in characters:
        if c == '\\':
            entries[-1] += next(characters, '')
        elif c == ',':
            entries.append('')
        else:
            entries[-1] += c
    return entries


def screen_mapping(cp):
    """Which screen shows which file of the desktop folder: desktop:/<name>,<screen>,<activity> triples"""
    raw = cp.get('ScreenMapping', 'screenMapping', fallback='') if cp.has_section('ScreenMapping') else ''
    parts = config_list(raw)
    mapping = {}
    for i in range(0, len(parts) - 2, 3):
        name = parts[i]
        if name.startswith('desktop:/'):
            name = urllib.parse.unquote(name[len('desktop:/'):])
        try:
            mapping[(name, parts[i + 2])] = int(parts[i + 1])
        except ValueError:
            continue
    return mapping


def desktop_dir(general):
    """The folder Folder View shows, None for a location that is no local folder (the files linked to an activity)"""
    url = general.get('url', '')
    if url.startswith('file://'):
        return urllib.parse.unquote(url[len('file://'):])
    if url.startswith(('/', '~')):
        return os.path.expanduser(url)
    if url and not url.startswith('desktop:/'):
        return None
    try:
        out = subprocess.run(['xdg-user-dir', 'DESKTOP'], capture_output=True, text=True, timeout=3)
        if out.returncode == 0 and out.stdout.strip():
            return out.stdout.strip()
    except (OSError, subprocess.SubprocessError):
        pass
    return os.path.expanduser('~/Desktop')


def saved_positions(general, width, height):
    """Folder View keeps one entry per resolution: [item count, cells per stripe, name, stripe, index in stripe, ...]"""
    raw = general.get('positions', '')
    # the ones of an earlier manual arrangement stay in the file while Folder View sorts
    if not raw or general.get('sortMode', SORT_NAME) != SORT_MANUAL:
        return {}
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        return {}
    arr = data.get(f'{width}x{height}')
    if not isinstance(arr, list) or len(arr) < 2:
        return {}
    icons = {}
    for i in range(2, len(arr) - 2, 3):
        name = str(arr[i])
        if name.startswith('desktop:/'):
            name = urllib.parse.unquote(name[len('desktop:/'):])
        elif name.startswith('file://'):
            name = os.path.basename(urllib.parse.unquote(name))
        try:
            icons[name] = (int(arr[i + 1]), int(arr[i + 2]))
        except (TypeError, ValueError):
            continue
    return icons


def type_and_icon(path):
    info = Gio.File.new_for_path(path).query_info('standard::icon,standard::content-type',
                                                   Gio.FileQueryInfoFlags.NONE, None)
    content_type = info.get_content_type()
    if content_type != 'application/x-zerosize':
        return content_type, info.get_icon()
    content_type = Gio.content_type_guess(path, None)[0]
    return content_type, Gio.content_type_get_icon(content_type)


def content_type_of(path):
    try:
        return type_and_icon(path)[0]
    except GLib.Error:
        return ''


def icon_for_path(path):
    names = []
    try:
        content_type, icon = type_and_icon(path)
        if isinstance(icon, Gio.ThemedIcon):
            names = [n for n in icon.get_names() if n != 'text-x-generic']
        generic = Gio.content_type_get_generic_icon_name(content_type)
        if generic:
            names.append(generic)
    except GLib.Error:
        pass
    names.append('folder' if os.path.isdir(path) else 'text-x-generic')
    return names


def desktop_entry(path):
    kf = GLib.KeyFile()
    try:
        kf.load_from_file(os.path.realpath(path), GLib.KeyFileFlags.NONE)
    except GLib.Error:
        return None, None
    values = []
    for read in (lambda: kf.get_locale_string('Desktop Entry', 'Name', None), lambda: kf.get_string('Desktop Entry', 'Icon')):
        try:
            values.append(read())
        except GLib.Error:
            values.append(None)
    return values[0], values[1]


def file_filter(general):
    """Whether Folder View shows a file: filterMode 0 = all, 1 = only the matching ones, 2 = all but those"""
    mode = general.get('filterMode', '0')
    hidden = general.get('showHiddenFiles', 'false') == 'true'
    patterns = general.get('filterPattern', '*').lower().split(' ')
    types = set(config_list(general.get('filterMimeTypes', 'all/all'))) - {''}

    def matches(name, path):
        if patterns != [''] and not any(fnmatch.fnmatchcase(name.lower(), p) for p in patterns):
            return False
        if not types:
            return mode == '1'
        return bool(types & {'all/all', 'all/allfiles'}) or content_type_of(path) in types

    def shown(name, path):
        if name.startswith('.') and not hidden:
            return False
        return mode not in ('1', '2') or matches(name, path) == (mode == '1')

    return shown


def sort_value(path, is_dir, mode):
    try:
        if mode == SORT_SIZE:
            return len(os.listdir(path)) if is_dir else os.stat(path).st_size
        if mode == SORT_DATE:
            return int(os.stat(path).st_mtime)
    except OSError:
        return -1
    if mode == SORT_TYPE:
        return Gio.content_type_get_description(content_type_of(path) or 'application/octet-stream')
    return 0


def read_entries(directory, general, entry_names):
    entries = []
    try:
        names = os.listdir(directory) if directory else []
    except OSError:
        return entries
    mode = general.get('sortMode', SORT_NAME)
    shown = file_filter(general)
    for name in names:
        path = os.path.join(directory, name)
        if not shown(name, path):
            continue
        label, icon = (None, None)
        if name.endswith('.desktop'):
            label, icon = desktop_entry(path)
            if not entry_names:
                label = None
        is_dir = os.path.isdir(path)
        entries.append({
            'file': name,
            'label': label or name,
            'icon': [icon] if icon else icon_for_path(path),
            'dir': is_dir,
            'sort': sort_value(path, is_dir, mode),
        })
    key = lambda e: (e['sort'], locale.strxfrm(e['label'].casefold()))
    entries.sort(key=key, reverse=general.get('sortDesc', 'false') == 'true')
    if general.get('sortDirsFirst', 'true') != 'false' or mode == SORT_SIZE:
        entries.sort(key=lambda e: not e['dir'])
    return entries


def whole_number(general, key, default):
    text = str(general.get(key, default))
    return int(text) if text.isdigit() else default


class Metrics:
    """Cell size of Folder View's icon grid (FolderView.qml, gridView.cellWidth/cellHeight)"""

    def __init__(self, general, font_px, view_w, view_h):
        size_idx = whole_number(general, 'iconSize', 3)
        self.icon = ICON_SIZES[size_idx] if 0 <= size_idx < len(ICON_SIZES) else 64
        grid_unit = font_px
        label_width = whole_number(general, 'labelWidth', 1)
        text_lines = whole_number(general, 'textLines', 2)
        cell_w = max(self.icon + 2 * grid_unit + 2 * SMALL_SPACING, SMALL_ICON * (label_width * 2 + 4))
        cell_h = self.icon + grid_unit * text_lines + SMALL_SPACING * 3
        self.cell_w = cell_w + self._extra(cell_w, view_w)
        self.cell_h = cell_h + self._extra(cell_h, view_h)
        self.lines = text_lines
        self.top = SMALL_SPACING * 2
        self.exact = False

    @staticmethod
    def _extra(cell, container):
        count = container // cell if cell else 0
        if count <= 0:
            return 0
        return int(max(container - count * cell, 0) / count)


class WidgetMetrics:
    """An Icon widget is as big as Plasma made it, its icon is the smaller side minus 24 px (72 px in the default 96 x 96)"""

    def __init__(self, width, height, lines):
        self.cell_w = width
        self.cell_h = height
        self.lines = lines
        self.icon = max(SMALL_ICON, min(width, height) - 24)
        self.top = 0
        self.exact = True


def split_between_screens(entries, mapping, containment, cp, live):
    """With one Folder View per screen on the desktop folder, every file is shown on one screen only, a new file (not in
    the mapping yet) on the last one (checked on Plasma 6.7 with two screens). Folder Views of screens that are gone
    (screen number not below Plasma's screen count) don't count, their files go to the first screen"""
    screens = sorted(c['screen'] for c in folder_view_containments(cp)
                     if c['activity'] == containment['activity'] and 0 <= c['screen'] < live)
    if len(screens) < 2:
        return entries
    here = containment['screen']
    mine = []
    for e in entries:
        target = mapping.get((e['file'], containment['activity']))
        if target is None:
            target = screens[-1]
        elif target not in screens:
            target = screens[0]
        if target == here:
            mine.append(e)
    return mine


def place(entries, saved, general, m, view_w, view_h):
    """Cell (column, row) per entry: saved ones stay, the others take the free cells in flow order"""
    columns_first = general.get('arrangement', '0') == '1'
    right = general.get('alignment', '0') == '1'
    per_row = max(view_w // m.cell_w, 1)
    per_col = max(view_h // m.cell_h, 1)
    saved = {name: (stripe, index) if columns_first else (index, stripe) for name, (stripe, index) in saved.items()}
    taken = set(saved.values())
    cells = {}
    cursor = 0

    def cell_at(n):
        if columns_first:
            return n // per_col, n % per_col
        return n % per_row, n // per_row

    for e in entries:
        if e['file'] in saved:
            cells[e['file']] = saved[e['file']]
            continue
        while cell_at(cursor) in taken:
            cursor += 1
        cells[e['file']] = cell_at(cursor)
        taken.add(cell_at(cursor))
    return cells, right


def same_output(a, b):
    """HDMI-1 and HDMI-A-1 are the same output, kscreen and GDK do not always spell it the same way"""
    return a.lower().replace('-a-', '-') == b.lower().replace('-a-', '-')


def parse_kscreen_outputs(text):
    """kscreen-doctor -j: [(name, [(x, y, width, height), ...]), ...] of the enabled, connected outputs; the rectangles
    are the size as listed and the size divided by the scale (GDK reports logical pixels)"""
    try:
        data = json.loads(text)
    except ValueError:
        return []
    outputs = data.get('outputs') if isinstance(data, dict) else None
    if not isinstance(outputs, list):
        return []
    found = []
    for output in outputs:
        if not isinstance(output, dict):
            continue
        name = output.get('name')
        pos, size = output.get('pos'), output.get('size')
        if not isinstance(name, str) or not isinstance(pos, dict) or not isinstance(size, dict):
            continue
        if output.get('enabled') is False or output.get('connected') is False:
            continue
        try:
            x, y, w, h = int(pos['x']), int(pos['y']), int(size['width']), int(size['height'])
            scale = float(output.get('scale') or 1)
        except (KeyError, TypeError, ValueError):
            continue
        rects = [(x, y, w, h)]
        if scale > 0 and scale != 1:
            rects.append((x, y, round(w / scale), round(h / scale)))
        found.append((name, rects))
    return found


def kscreen_outputs():
    try:
        out = subprocess.run(['kscreen-doctor', '-j'], capture_output=True, text=True, timeout=5)
    except (OSError, subprocess.SubprocessError):
        return []
    return parse_kscreen_outputs(out.stdout) if out.returncode == 0 else []


def pick_monitor_index(monitors, connector, outputs):
    """Index into monitors [(name or None, (x, y, w, h)), ...] of the one the connector names, None when it is not there;
    outputs is kscreen's list for the case GDK spells the name differently"""
    if not monitors:
        return None
    if connector is None:
        return 0
    for i, (name, _rect) in enumerate(monitors):
        if isinstance(name, str) and same_output(name, connector):
            return i
    for name, rects in outputs:
        if same_output(name, connector):
            for i, (_name, rect) in enumerate(monitors):
                if rect in rects:
                    return i
    return None


def read_font():
    family, pt, weight, italic = 'Noto Sans', 10, 400, False
    font = kreadconfig('kdeglobals', 'General', 'font').split(',')
    if len(font) >= 6:
        family = font[0] or family
        try:
            pt = float(font[1])
            italic = font[5] == '1'
            weight = int(font[4])
            weight = weight * 8 if weight <= 100 else weight
        except ValueError:
            pass
    return family, pt, weight, italic


def choose_monitor(display, connector):
    monitors = display.get_monitors()
    listed = []
    for i in range(monitors.get_n_items()):
        mon = monitors.get_item(i)
        geo = mon.get_geometry()
        listed.append((mon.get_connector(), (geo.x, geo.y, geo.width, geo.height)))
    index = pick_monitor_index(listed, connector, [])
    if index is None:
        index = pick_monitor_index(listed, connector, kscreen_outputs())
    if index is None:
        print(f'no monitor {connector} (have {", ".join(name or "?" for name, _rect in listed) or "none"})', file=sys.stderr)
        if ORPHANED:
            wait_for_monitor(display)
        sys.exit(4)
    return monitors, index


def icon_widget(entry, m, theme, scale):
    box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=SMALL_SPACING)
    box.set_size_request(m.cell_w, m.cell_h)
    box.set_halign(Gtk.Align.START)
    box.set_valign(Gtk.Align.START)
    box.set_margin_top(m.top)

    image = Gtk.Image()
    image.set_pixel_size(m.icon)
    names = entry['icon']
    if os.path.isabs(names[0]):
        image.set_from_file(names[0])
    else:
        usable = [n for n in names if theme.has_icon(n)] or ['application-x-executable']
        paintable = theme.lookup_icon(usable[0], None, m.icon, scale, Gtk.TextDirection.NONE,
                                      Gtk.IconLookupFlags(0))
        trace('  usable', usable, 'paintable', paintable)
        if m.exact:
            image.set_from_icon_name(usable[0])
        elif paintable:
            image.set_from_paintable(paintable)
    image.set_halign(Gtk.Align.CENTER)
    box.append(image)

    label = Gtk.Label(label=entry['label'])
    label.set_halign(Gtk.Align.CENTER)
    label.set_justify(Gtk.Justification.CENTER)
    label.set_wrap(True)
    label.set_wrap_mode(Pango.WrapMode.WORD_CHAR)
    label.set_ellipsize(Pango.EllipsizeMode.END)
    label.set_lines(m.lines)
    label.set_max_width_chars(-1)
    label.set_size_request(max(m.cell_w - 2 * SMALL_SPACING, -1), -1)
    label.add_css_class('icon-label')
    box.append(label)
    return box


class Overlay:
    def __init__(self, index, monitor, monitors, display, font):
        self.index = index
        self.monitor = monitor
        self.monitors = monitors
        self.display = display
        self.font_family, self.font_pt, self.font_weight, self.font_italic = font
        self.layer = None
        self.size = (0, 0)
        self.font_px = 20
        self.screen = None
        self.reserved = None
        self.children = []
        self.widgets = {}
        self.zone = 0
        self.rebuild = self.retry = self.poll = self.exit = 0
        self.rebuilt = 0.0
        self.quiet = self.retries = 0
        self.leaving = False
        self.empty = cairo.Region()
        self.window = None
        self.app = None
        self.folder = None
        self.folder_monitor = None
        self.config_monitor = None
        self.parent = os.getppid()
        self.orphaned = ORPHANED

    def font_height_px(self):
        layout = Pango.Layout.new(self.window.get_pango_context())
        desc = Pango.FontDescription.new()
        desc.set_family(self.font_family)
        desc.set_size(int(self.font_pt * Pango.SCALE))
        layout.set_font_description(desc)
        metrics = layout.get_context().get_metrics(desc, None)
        return round((metrics.get_ascent() + metrics.get_descent()) / Pango.SCALE)

    def apply_input_region(self, *_):
        surface = self.window.get_surface()
        if surface:
            surface.set_input_region(self.empty)

    def relayout(self, width=None, height=None):
        layer = self.layer
        if width is not None:
            self.size = (width, height)
        view_w, view_h = self.size
        self.rebuilt = time.monotonic()
        geo = self.monitor.get_geometry()
        sized = view_w > 0 and view_h > 0
        # widgets None: Plasma did not answer
        screen, reserved, widgets, live = None, None, [], self.monitors.get_n_items()
        if sized:
            screen, reserved, live = plasma_layout(geo, self.index, live)
            widgets = plasma_icon_widgets(screen) if reserved is not None else []
        if sized and self.children and (
                (reserved is None and self.reserved is not None) or widgets is None):
            self.retry_later()
            return False
        for child in list(self.children):
            layer.remove(child)
        self.children = []
        self.widgets = {}
        if not sized:
            return False

        cp = read_config(APPLETSRC)
        self.screen = screen if reserved is not None else None
        if reserved is not None:
            self.reserved = reserved
            if self.zone != -1:
                self.zone = -1
                Gtk4LayerShell.set_exclusive_zone(self.window, -1)
        pad_left, pad_top, pad_right, pad_bottom = reserved or (0, 0, 0, 0)
        view_w -= pad_left + pad_right
        view_h -= pad_top + pad_bottom
        containment = folder_view_for(cp, screen)
        general = containment['general']
        trace(f'monitor {self.index} {geo.x},{geo.y} {geo.width}x{geo.height} plasma screen {screen} reserved {reserved}')
        if DEBUG:
            trace('folder views', [(c['section'], c['screen'], c['activity']) for c in folder_view_containments(cp)])
            trace('chosen', containment.get('section', 'fallback'), 'general', general)
        m = Metrics(general, self.font_px, view_w, view_h)
        saved = saved_positions(general, geo.width, geo.height)
        on_desktop = general.get('url', '') in ('', 'desktop:/')
        folder = None if containment.get('plain') else desktop_dir(general)
        self.watch_folder(folder)
        entries = read_entries(folder, general, on_desktop)
        if DEBUG:
            trace('desktop dir', folder, 'entries', [(e['file'], e['dir']) for e in entries])
        if on_desktop:
            mapping = screen_mapping(cp)
            trace('screen mapping', mapping)
            entries = split_between_screens(entries, mapping, containment, cp, live)
            trace('kept for this screen', [e['file'] for e in entries])
        cells, right = place(entries, saved, general, m, view_w, view_h)
        theme = Gtk.IconTheme.get_for_display(self.display)

        self.draw_entries(entries, cells, right, m, view_w, pad_left, pad_top, theme)
        if reserved is None or widgets is None:
            widgets = widgets or []
            self.retry_later()
        else:
            self.retries = 0
        self.draw_widgets(widgets, m, theme)
        if self.widgets:
            self.follow_on()
        return False

    def draw_entries(self, entries, cells, right, m, view_w, pad_left, pad_top, theme):
        for e in entries:
            col, row = cells[e['file']]
            x = col * m.cell_w
            if right:
                x = view_w - (col + 1) * m.cell_w
            trace('draw', e['file'], 'cell', (col, row), 'at', (x, row * m.cell_h), 'icon names', e['icon'])
            widget = icon_widget(e, m, theme, self.window.get_scale_factor())
            self.layer.put(widget, pad_left + max(0, x), pad_top + max(0, row * m.cell_h))
            self.children.append(widget)

    def draw_widgets(self, widgets, m, theme):
        for wid, x, y, w, h, local_path, url in widgets:
            entry = widget_entry(local_path, url)
            trace('widget', entry['file'], 'at', (x, y), 'size', (w, h), 'icon names', entry['icon'])
            widget = icon_widget(entry, WidgetMetrics(w, h, m.lines), theme, self.window.get_scale_factor())
            self.layer.put(widget, max(0, x), max(0, y))
            self.children.append(widget)
            self.widgets[wid] = {'node': widget, 'geo': (x, y, w, h)}

    def on_layout(self, surface, width, height):
        self.apply_input_region()
        if (width, height) != self.size:
            GLib.idle_add(self.relayout, width, height)

    def watch(self, folder, changed):
        try:
            monitor = Gio.File.new_for_path(folder).monitor_directory(Gio.FileMonitorFlags.NONE, None)
        except GLib.Error:
            return None
        monitor.connect('changed', changed)
        return monitor

    def watch_folder(self, folder):
        if folder == self.folder:
            return
        if self.folder_monitor:
            self.folder_monitor.cancel()
        self.folder = folder
        self.folder_monitor = self.watch(folder, self.schedule_rebuild) if folder else None

    def schedule_rebuild(self, *_):
        if self.rebuild:
            GLib.source_remove(self.rebuild)
        self.rebuild = GLib.timeout_add(300, self.run_rebuild)

    def run_rebuild(self):
        self.rebuild = 0
        self.relayout()
        return False

    def retry_later(self):
        """Plasma didn't answer: tries the rebuild again, 2 s later and 2 s longer each time, up to RETRY_LIMIT times"""
        if self.retry or self.retries >= RETRY_LIMIT:
            return
        self.retries += 1
        self.retry = GLib.timeout_add(2000 * self.retries, self.run_retry)

    def run_retry(self):
        self.retry = 0
        self.relayout()
        return False

    def arm_follow(self, ms):
        if self.poll:
            GLib.source_remove(self.poll)
        self.poll = GLib.timeout_add(ms, self.follow_widgets)

    def follow_on(self):
        self.arm_follow(ACTIVE_POLL_MS if self.quiet <= ACTIVE_QUIET_TICKS else IDLE_POLL_MS)

    def follow_widgets(self):
        """Plasma's widget geometry is live while one is dragged but its config file is only rewritten after the drop:
        asks for it every 150 ms, every 16 ms while something moves, and moves the drawn icons along"""
        self.poll = 0
        screen = self.screen
        known = self.widgets
        if screen is None or not known:
            return False
        now = plasma_widget_geometry(screen)
        if now is None:
            self.arm_follow(FAILED_POLL_MS)
            return False
        if set(now) != set(known) or any(known[wid]['geo'][2:] != now[wid][2:] for wid in now):
            if time.monotonic() - self.rebuilt < 1:
                self.arm_follow(IDLE_POLL_MS)
            else:
                GLib.idle_add(self.relayout)
            return False
        for wid, item in known.items():
            x, y, w, h = now[wid]
            if (x, y) != item['geo'][:2]:
                item['geo'] = (x, y, w, h)
                trace('follow', wid, (x, y))
                self.layer.move(item['node'], max(0, x), max(0, y))
                self.quiet = 0
        self.quiet += 1
        self.follow_on()
        return False

    def on_config_changed(self, _monitor, changed, *_):
        if self.widgets and os.path.basename(changed.get_path() or '').startswith(os.path.basename(APPLETSRC)):
            self.quiet = 0
            self.arm_follow(ACTIVE_POLL_MS)
        self.schedule_rebuild()

    def on_parent_gone(self, *_):
        if not self.orphaned:
            self.orphaned = True
            trace('we_manager is gone, drawing on while an engine runs')
            try:
                devnull = os.open(os.devnull, os.O_WRONLY)
                os.dup2(devnull, 2)
                os.close(devnull)
            except OSError:
                pass
        return False

    def watch_parent(self):
        if os.getppid() != self.parent:
            self.on_parent_gone()
        if self.orphaned and (not AFTER_QUIT or not engine_running()):
            self.app.quit()
            return False
        return True

    def on_monitors_changed(self, *_):
        if not self.leaving:
            self.leaving = True
            GLib.timeout_add(3000, self.leave)

    def leave(self):
        self.exit = EXIT_MONITORS_CHANGED
        self.app.quit()
        return False

    def style(self):
        css = Gtk.CssProvider()
        css.load_from_string(f"""
            window {{ background: transparent; }}
            .icon-label {{
                color: white;
                font-family: "{self.font_family}";
                font-size: {self.font_pt}pt;
                font-weight: {self.font_weight};
                font-style: {'italic' if self.font_italic else 'normal'};
                text-shadow: 0 1px 3px rgba(0, 0, 0, 0.9);
            }}
        """)
        Gtk.StyleContext.add_provider_for_display(self.display, css, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)

    def on_activate(self, app):
        self.window = Gtk.Window(application=app)
        _screen, reserved, _live = plasma_layout(self.monitor.get_geometry(), self.index, self.monitors.get_n_items())
        self.reserved = reserved
        Gtk4LayerShell.init_for_window(self.window)
        Gtk4LayerShell.set_layer(self.window, Gtk4LayerShell.Layer.BOTTOM)
        Gtk4LayerShell.set_namespace(self.window, 'desktop')
        Gtk4LayerShell.set_monitor(self.window, self.monitor)
        for edge in (Gtk4LayerShell.Edge.TOP, Gtk4LayerShell.Edge.BOTTOM,
                     Gtk4LayerShell.Edge.LEFT, Gtk4LayerShell.Edge.RIGHT):
            Gtk4LayerShell.set_anchor(self.window, edge, True)
        self.zone = -1 if self.reserved else 0
        Gtk4LayerShell.set_exclusive_zone(self.window, self.zone)
        Gtk4LayerShell.set_keyboard_mode(self.window, Gtk4LayerShell.KeyboardMode.NONE)

        self.font_px = self.font_height_px()
        self.style()

        self.layer = Gtk.Fixed()
        self.window.set_child(self.layer)

        self.window.connect('map', self.apply_input_region)
        self.window.present()
        tries = [0]

        def first_layout():
            tries[0] += 1
            width, height = self.window.get_width(), self.window.get_height()
            if width > 0 and height > 0 and self.size == (0, 0):
                self.relayout(width, height)
            return self.size == (0, 0) and tries[0] < 40

        GLib.timeout_add(250, first_layout)
        surface = self.window.get_surface()
        if surface:
            surface.connect('layout', self.on_layout)

        self.config_monitor = self.watch(CONFIG_HOME, self.on_config_changed)
        self.window.connect('notify::scale-factor', self.schedule_rebuild)
        self.monitor.connect('notify::geometry', self.schedule_rebuild)
        self.monitors.connect('items-changed', self.on_monitors_changed)

    def run(self):
        GLib.timeout_add_seconds(1, self.watch_parent)
        try:
            mode = os.fstat(0).st_mode
            piped = stat.S_ISFIFO(mode) or stat.S_ISSOCK(mode)
        except OSError:
            piped = False
        if piped:
            GLib.io_add_watch(0, GLib.PRIORITY_DEFAULT, GLib.IOCondition.HUP | GLib.IOCondition.ERR, self.on_parent_gone)
        GLib.unix_signal_add(GLib.PRIORITY_DEFAULT, signal.SIGTERM, lambda: self.app.quit() or False)
        self.app = Gtk.Application(application_id=f'com.wemanager.desktop-icons-overlay.screen{self.index}',
                                   flags=Gio.ApplicationFlags.NON_UNIQUE)
        self.app.connect('activate', self.on_activate)
        self.app.run(None)
        if self.orphaned and AFTER_QUIT and self.exit == EXIT_MONITORS_CHANGED:
            start_again()
        sys.exit(self.exit)


def main():
    connector = sys.argv[1] if len(sys.argv) > 1 else None
    display = Gdk.Display.get_default()
    if display is None or not Gtk4LayerShell.is_supported():
        print('no Wayland layer-shell', file=sys.stderr)
        sys.exit(3)

    try:
        locale.setlocale(locale.LC_ALL, '')
    except locale.Error as e:
        trace('locale', e)

    theme = kreadconfig('kdeglobals', 'Icons', 'Theme')
    if theme:
        Gtk.Settings.get_for_display(display).set_property('gtk-icon-theme-name', theme)

    monitors, index = choose_monitor(display, connector)
    screen_pid = pid_file(connector)
    take_over_screen(screen_pid)
    try:
        Overlay(index, monitors.get_item(index), monitors, display, read_font()).run()
    finally:
        release_screen(screen_pid)


if __name__ == '__main__':
    main()
