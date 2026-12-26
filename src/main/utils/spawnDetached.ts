import { spawn, type ChildProcess, type SpawnOptions } from 'child_process'

// Chromium leaves its fds open across exec. A program that outlives the app would hold them: the helpers of a crashed app
// never see their sockets close, an AppImage's old mount stays busy, two instances share cache files.
// dash can't close fds above 9, so bash. No 2>/dev/null around the loop: bash keeps the real stderr in an fd meanwhile,
// the loop would close that one too.
// --norc: a stdin pipe of Node is a socket, and bash takes that for a remote login that reads ~/.bashrc also with -c
const CLOSE_FDS_AND_EXEC = 'for fd in /proc/$$/fd/*; do fd=${fd##*/}; [ "$fd" -gt 2 ] 2>/dev/null && eval "exec $fd>&-"; done; exec "$0" "$@"'

/** Starts a program that may outlive the app, with nothing of it but stdin, stdout and stderr. A program that is missing
 *  ends with code 127 instead of an error event */
export function spawnDetached(command: string, args: string[], options: Omit<SpawnOptions, 'detached'> = {}): ChildProcess {
  return spawn('bash', ['--norc', '-c', CLOSE_FDS_AND_EXEC, command, ...args], { ...options, detached: true })
}
