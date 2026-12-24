/**
 * Non-executing library entry point for `@notecove/cli`, imported via the
 * `@notecove/cli/lib` exports subpath. Unlike `./index.ts` (the `notecove` CLI binary's
 * own entry, which unconditionally calls `program.parseAsync()` on import), importing
 * this module runs no code and has no side effects — safe for desktop's Electron main
 * process to import in-process to drive remote CLI/headless installs without shelling
 * out to a child `notecove` process.
 */
export {
  installCliOnRemote,
  type InstallCliOnRemoteOptions,
  type RemoteInstallCache,
} from './lib/remote-cli-provision.js';
export {
  installHeadlessOnRemote,
  type InstallHeadlessOptions,
  type InstallHeadlessResult,
} from './headless-install/orchestrate.js';
export {
  ensureRemoteProfileExists,
  type ProfileTarget,
} from './headless-install/ensure-profile.js';
export { CLI_VERSION } from './version.js';
