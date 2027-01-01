/**
 * Whoever started the app can close its end of our output (a launcher that quits, a closed terminal). Every line logged
 * after that raised an uncaught EPIPE, and the engines' output is logged all the time.
 */
export function ignoreClosedOutput(): void {
  for (const stream of [process.stdout, process.stderr]) stream.on('error', () => {})
}
