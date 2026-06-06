/**
 * Lightweight shared state for the CLI server.
 *
 * Kept separate from `cli-server.ts` (which has heavy Electron/service imports)
 * so consumers like IPC handlers can read the active limit without loading the
 * whole server module.
 */

// The maxMB value the CLI server's Fastify bodyLimit was sized for. Fixed at
// server creation; the renderer reads this to decide whether a restart is needed
// when the configured max attachment size is raised.
let activeCliServerMaxMB: number | null = null;

export function setActiveCliServerMaxMB(maxMB: number): void {
  activeCliServerMaxMB = maxMB;
}

/** The maxMB the running CLI server's bodyLimit was sized for, or null if not started. */
export function getActiveCliServerMaxMB(): number | null {
  return activeCliServerMaxMB;
}
