let activeWorkerTerminator: (() => void) | null = null;

/**
 * Registers the weekly simulation worker's synchronous terminator once the
 * worker client chunk is loaded, allowing menu/store entrypoints to terminate
 * an active worker without statically bundling the worker client.
 */
export function registerWeeklyWorkerTerminator(terminator: () => void): void {
  activeWorkerTerminator = terminator;
}

/** Synchronously terminates the weekly simulation worker if it has been loaded. */
export function terminateRegisteredWeeklyWorker(): void {
  activeWorkerTerminator?.();
}
