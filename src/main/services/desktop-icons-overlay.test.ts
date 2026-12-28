import { spawnSync } from 'child_process'
import * as path from 'path'
import { describe, expect, it } from 'vitest'

const SCRIPT = path.join(__dirname, 'desktop-icons-overlay.py')

// GTK is not needed for the parts that only read text
const PRELUDE = `
import importlib.util, json, sys
from unittest.mock import MagicMock
for name in ('cairo', 'gi', 'gi.repository'):
    sys.modules[name] = MagicMock()
spec = importlib.util.spec_from_file_location('overlay', ${JSON.stringify(SCRIPT)})
overlay = importlib.util.module_from_spec(spec)
sys.dont_write_bytecode = True
spec.loader.exec_module(overlay)
`

function python(code: string, input = ''): { status: number | null; stdout: string; stderr: string } {
  return spawnSync('python3', ['-c', PRELUDE + code], { encoding: 'utf8', input })
}

const available = spawnSync('python3', ['--version']).status === 0

describe.skipIf(!available)('the desktop icons overlay', () => {
  it('keeps the screens of all files when one has a comma in its name', () => {
    // as KConfig writes the list ['desktop:/a.txt', '0', 'act', 'desktop:/Report, final.pdf', ...]
    const line = 'screenMapping=desktop:/a.txt,0,act,desktop:/Report\\\\, final.pdf,1,act,desktop:/z%20z.txt,1,act'
    const run = python(`
import configparser
cp = configparser.RawConfigParser(strict=False, interpolation=None)
cp.optionxform = str
cp.read_string(sys.stdin.read())
print(json.dumps([[name, screen] for (name, _), screen in overlay.screen_mapping(cp).items()]))
`, `[ScreenMapping]\n${line}\n`)
    expect(run.stderr).toBe('')
    expect(JSON.parse(run.stdout)).toEqual([['a.txt', 0], ['Report, final.pdf', 1], ['z z.txt', 1]])
  })

  const CP = `
import os
def config(text):
    cp = overlay.configparser.RawConfigParser(strict=False, interpolation=None)
    cp.optionxform = str
    cp.read_string(text)
    return cp
`
  const values = (code: string): unknown => {
    const run = python(CP + code)
    expect(run.stderr).toBe('')
    return JSON.parse(run.stdout)
  }

  it('uses the saved positions only for a manual arrangement', () => {
    expect(values(`
pos = '{"10x10": ["1", "1", "desktop:/a", "2", "3"]}'
print(json.dumps([overlay.saved_positions({'positions': pos, **more}, 10, 10) for more in ({'sortMode': '-1'}, {'sortMode': '0'}, {})]))
`)).toEqual([{ a: [2, 3] }, {}, {}])
  })

  it('sorts and filters like Folder View', () => {
    expect(values(`
import tempfile
overlay.icon_for_path = lambda path: ['x']
overlay.content_type_of = lambda path: 'text/plain' if path.endswith('.txt') else 'image/png'
with tempfile.TemporaryDirectory() as d:
    for name, size, when in (('b.txt', 1, 30), ('a.png', 3, 10), ('c.TMP', 2, 20), ('.h', 0, 5)):
        path = os.path.join(d, name)
        open(path, 'w').write('x' * size)
        os.utime(path, (when, when))
    os.mkdir(os.path.join(d, 'z'))
    os.utime(os.path.join(d, 'z'), (15, 15))
    show = lambda **general: [e['file'] for e in overlay.read_entries(d, general, True)]
    print(json.dumps([
        show(), show(sortDesc='true'), show(sortMode='1'), show(sortMode='2', sortDirsFirst='false'),
        show(filterMode='2', filterPattern='*.tmp *.png'), show(filterMode='1', filterMimeTypes='text/plain'),
        show(filterMode='2'), show(showHiddenFiles='true'), overlay.read_entries(None, {}, True)]))
`)).toEqual([
      ['z', 'a.png', 'b.txt', 'c.TMP'], ['z', 'c.TMP', 'b.txt', 'a.png'], ['z', 'b.txt', 'c.TMP', 'a.png'], ['a.png', 'z', 'c.TMP', 'b.txt'],
      ['z', 'b.txt'], ['b.txt'],
      [], ['z', '.h', 'a.png', 'b.txt', 'c.TMP'], []
    ])
  })

  it('finds the folder of a typed location and none for linked files', () => {
    expect(values(`
os.environ['HOME'] = '/home/me'
print(json.dumps([overlay.desktop_dir({'url': url}) for url in ('/tmp', '~/x', 'file:///a%20b', 'activities:/current/')]))
`)).toEqual(['/tmp', '/home/me/x', '/a b', null])
  })

  it('draws no files on a screen with the plain Desktop layout', () => {
    expect(values(`
cp = config('''[Containments][1]
plugin=org.kde.plasma.folder
lastScreen=0
[Containments][2]
plugin=org.kde.desktopcontainment
lastScreen=1
''')
print(json.dumps([[overlay.folder_view_for(cp, n)['screen'], overlay.folder_view_for(cp, n).get('plain', False)] for n in (0, 1, 2)]))
`)).toEqual([[0, false], [1, true], [0, false]])
  })

  it('reads the config of XDG_CONFIG_HOME', () => {
    const run = spawnSync('python3', ['-c', `${PRELUDE}print(overlay.APPLETSRC)`], { encoding: 'utf8', env: { ...process.env, XDG_CONFIG_HOME: '/conf' } })
    expect(run.stdout.trim()).toBe('/conf/plasma-org.kde.plasma.desktop-appletsrc')
  })

  it('loads icons for the scale of the screen', () => {
    expect(values(`
from types import SimpleNamespace
theme = MagicMock()
overlay.icon_widget({'icon': ['folder'], 'label': 'x'}, SimpleNamespace(cell_w=9, cell_h=9, top=0, icon=64, exact=False, lines=2), theme, 2)
print(json.dumps(theme.lookup_icon.call_args.args[2:4]))
`)).toEqual([64, 2])
  })

  it('watches the new folder after the location changed', () => {
    expect(values(`
view = overlay.Overlay(0, None, None, None, ('x', 1, 400, False))
old = MagicMock()
view.watch = lambda folder, changed: old
view.watch_folder('/a')
view.watch_folder('/a')
before = old.cancel.call_count
view.watch_folder('/b')
print(json.dumps([before, old.cancel.call_count, view.folder]))
`)).toEqual([0, 1, '/b'])
  })

  it('starts with a locale that is not installed', () => {
    expect(values(`
def refuse(*_):
    raise overlay.locale.Error('unsupported locale setting')
overlay.locale.setlocale = refuse
overlay.choose_monitor = lambda *_: sys.exit(print('"on"') or 0)
overlay.kreadconfig = lambda *_: ''
overlay.main()
`)).toBe('on')
  })
})
