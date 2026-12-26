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
})
