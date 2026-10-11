/**
 * Locations of the debug logs written when NODE_ENV === 'test' (read back by E2E specs).
 *
 * Derived from os.tmpdir() so they are valid on every platform; hard-coded /tmp and /var/tmp
 * do not exist on Windows.
 */
import { tmpdir } from 'os';
import { join } from 'path';

export const AUTO_CLEANUP_LOG = join(tmpdir(), 'auto-cleanup.log');
export const CRDT_DEBUG_LOG = join(tmpdir(), 'crdt-debug.log');
export const ELECTRON_ENV_LOG = join(tmpdir(), 'electron-env.log');
