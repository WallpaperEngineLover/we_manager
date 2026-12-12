#!/usr/bin/env python3
"""
System-wide shortcuts for we_manager on Wayland, through the GlobalShortcuts desktop portal.

Electron has its own portal support, but it only asks the portal to bind keys the desktop has never
listed, and KDE activates nothing without that call, so its keys were dead after a restart.

Usage: portal-shortcuts.py APP_ID '[["next-Ctrl+Alt+N", "Next wallpaper", "CTRL+ALT+n"], ...]' [--ask-again]
--ask-again first drops every id KDE keeps for the app: it asks only about ids it has never seen, and one whose
dialog was cancelled or closed stays there without a key
Prints one JSON object per line: {"bound": [ids], "unassigned": [ids the desktop gave no key]} once, then
{"activated": id} for every key press
Exit codes: 2 PyGObject is missing, 3 the portal failed, 4 the desktop does not know the app, 5 declined
Quits when stdin closes
"""

import json
import os
import sys

try:
    from gi.repository import Gio, GLib
except ImportError as e:
    print(f'missing: {e}', file=sys.stderr)
    sys.exit(2)

PORTAL = 'org.freedesktop.portal.Desktop'
PORTAL_PATH = '/org/freedesktop/portal/desktop'
SHORTCUTS = 'org.freedesktop.portal.GlobalShortcuts'
EXIT_PORTAL = 3
EXIT_UNKNOWN_APP = 4
EXIT_DECLINED = 5


def leave(code, reason=''):
    if reason:
        print(reason, file=sys.stderr, flush=True)
    os._exit(code)


def emit(message):
    try:
        print(json.dumps(message), flush=True)
    except OSError:
        leave(0)


def on_stdin(fd, _condition):
    if not os.read(fd, 4096):
        leave(0)
    return True


class Portal:
    def __init__(self):
        self.bus = Gio.bus_get_sync(Gio.BusType.SESSION)
        self.sender = self.bus.get_unique_name()[1:].replace('.', '_')
        self.session = None

    def call(self, interface, method, parameters):
        return self.bus.call_sync(PORTAL, PORTAL_PATH, interface, method, parameters, None,
                                  Gio.DBusCallFlags.NONE, -1, None)

    def listen(self, interface, signal, path, handler):
        def forward(_bus, _sender, _path, _interface, _signal, parameters):
            handler(*parameters.unpack())

        return self.bus.signal_subscribe(PORTAL, interface, signal, path, None, Gio.DBusSignalFlags.NONE, forward)

    def request(self, method, signature, arguments, options):
        token = f'wemanager{os.getpid()}{method}'
        loop = GLib.MainLoop()
        answer = []

        def on_response(code, results):
            answer.append((code, results))
            loop.quit()

        path = f'{PORTAL_PATH}/request/{self.sender}/{token}'
        subscription = self.listen('org.freedesktop.portal.Request', 'Response', path, on_response)
        options['handle_token'] = GLib.Variant('s', token)
        self.call(SHORTCUTS, method, GLib.Variant(signature, (*arguments, options)))
        loop.run()
        self.bus.signal_unsubscribe(subscription)
        code, results = answer[0]
        if code != 0:
            leave(EXIT_DECLINED if code == 1 else EXIT_PORTAL, f'{method} answered {code}')
        return results

    def register(self, app_id):
        """Names the app for processes the desktop cannot identify by themselves, false when it has no such app"""
        try:
            self.call('org.freedesktop.host.portal.Registry', 'Register', GLib.Variant('(sa{sv})', (app_id, {})))
        except GLib.Error as e:
            # older portals have no registry and work out the app id on their own
            return 'App info not found' not in e.message
        return True

    def kglobalaccel(self, path, interface, method, parameters=None):
        return self.bus.call_sync('org.kde.kglobalaccel', path, interface, method, parameters, None,
                                  Gio.DBusCallFlags.NO_AUTO_START, -1, None).unpack()[0]

    def forget_others(self, app_id, wanted):
        """KDE keeps every id ever bound, and an old one makes it report a conflict when its keys move"""
        try:
            component = self.kglobalaccel('/kglobalaccel', 'org.kde.KGlobalAccel', 'getComponent',
                                          GLib.Variant('(s)', (app_id,)))
            for name in set(self.kglobalaccel(component, 'org.kde.kglobalaccel.Component', 'shortcutNames')) - wanted:
                self.kglobalaccel('/kglobalaccel', 'org.kde.KGlobalAccel', 'unregister',
                                  GLib.Variant('(ss)', (app_id, name)))
        except GLib.Error:
            pass

    def restart_with_portal(self):
        """A restarted portal has forgotten the session and says nothing about it"""
        def on_owner(_bus, _sender, _path, _interface, _signal, parameters):
            if parameters.unpack()[2]:
                # the keys were settled before the restart, asking again would wipe them
                os.execv(sys.executable, [sys.executable, *[arg for arg in sys.argv if arg != '--ask-again']])

        self.bus.signal_subscribe('org.freedesktop.DBus', 'org.freedesktop.DBus', 'NameOwnerChanged',
                                  '/org/freedesktop/DBus', PORTAL, Gio.DBusSignalFlags.NONE, on_owner)

    def on_activated(self, session, shortcut, *_):
        if session == self.session:
            emit({'activated': shortcut})

    def bind(self, shortcuts):
        created = self.request('CreateSession', '(a{sv})', (),
                               {'session_handle_token': GLib.Variant('s', f'wemanager{os.getpid()}')})
        self.session = created['session_handle']
        self.listen(SHORTCUTS, 'Activated', PORTAL_PATH, self.on_activated)
        self.listen('org.freedesktop.portal.Session', 'Closed', self.session,
                    lambda *_: leave(EXIT_PORTAL, 'the portal closed the session'))
        wanted = [(name, {'description': GLib.Variant('s', text), 'preferred_trigger': GLib.Variant('s', trigger)})
                  for name, text, trigger in shortcuts]
        bound = self.request('BindShortcuts', '(oa(sa{sv})sa{sv})', (self.session, wanted, ''), {}).get('shortcuts', [])
        # KDE answers an id it already knows without asking, its trigger stays empty when it never got a key
        emit({'bound': [name for name, _ in bound],
              'unassigned': [name for name, info in bound if info.get('trigger_description') == '']})


def main():
    # --forget <app id>: drops every key the portal left in KDE's kglobalaccel, which keeps grabbing them for nobody
    # while the app takes its keys through X11 (XWayland)
    if len(sys.argv) == 3 and sys.argv[1] == '--forget':
        Portal().forget_others(sys.argv[2], set())
        return
    app_id, shortcuts = sys.argv[1], json.loads(sys.argv[2])
    ask_again = sys.argv[3:] == ['--ask-again']
    GLib.io_add_watch(0, GLib.PRIORITY_DEFAULT, GLib.IOCondition.IN | GLib.IOCondition.HUP, on_stdin)
    known = True
    try:
        portal = Portal()
        known = portal.register(app_id)
        portal.restart_with_portal()
        portal.forget_others(app_id, set() if ask_again else {name for name, _, _ in shortcuts})
        portal.bind(shortcuts)
    except GLib.Error as e:
        leave(EXIT_PORTAL if known else EXIT_UNKNOWN_APP, e.message)
    GLib.MainLoop().run()


if __name__ == '__main__':
    main()
