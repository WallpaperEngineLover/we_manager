/** The engine ran and crashed, onLweExit reports it as well */
export class EngineCrashError extends Error {}

/** The program itself could not start (a missing library), which no other wallpaper changes */
export class EngineStartError extends Error {}
