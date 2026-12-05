/**
 * Builds the `(sdId) => Promise<{ watermarks, crdtHealth }>` callback shape gh#111
 * Phase 5's diagnostic-request/response round trip needs, from the CLI-level inputs
 * (`disk`/`root`/`db`/`secretOptions`/`io`/`keystore`) a given call site already has
 * lying around for its own SD. One function because the computation is identical
 * whichever side wants it: answering a peer's `diagnostic-request` about our own SD
 * (`SyncAgentBridgeOptions.onDiagnosticRequest`) and building the "local" half of our
 * own `writeVerifyBundle` call (`createRemoteLinkSession`'s `onConfirmed` hook) both
 * just want "this side's own watermarks + crdt-health", nothing peer-specific.
 */

import type { FileSystemAdapter } from '@notecove/shared';
import type { SdKeyResolutionIo, SdSecretOptions, KeystoreProvider } from '@notecove/shared';
import Database from 'better-sqlite3';
import { buildLinkStatusReport, type SdStatusReport } from './link-status.js';
import { runCrdtHealth } from './crdt-health-invoke.js';

export interface DiagnosticResponderOptions {
  disk: FileSystemAdapter;
  root: string;
  db: InstanceType<typeof Database>;
  secretOptions: SdSecretOptions;
  io: SdKeyResolutionIo;
  keystore?: KeystoreProvider | null;
  /** Forwarded to `runCrdtHealth` for an encrypted SD; omit to accept its non-fatal error fallback. */
  passphrase?: string;
  /** Forwarded to `runCrdtHealth`'s `binary` option; override in tests. */
  crdtHealthBinary?: string;
}

export function makeDiagnosticResponder(
  options: DiagnosticResponderOptions
): (sdId: string) => Promise<{ watermarks: SdStatusReport; crdtHealth: string }> {
  return async (sdId: string) => {
    const watermarks = await buildLinkStatusReport({
      disk: options.disk,
      root: options.root,
      sdId,
      db: options.db,
      secretOptions: options.secretOptions,
      io: options.io,
      keystore: options.keystore,
    });
    const crdtHealth = await runCrdtHealth(options.root, {
      binary: options.crdtHealthBinary,
      passphrase: options.passphrase,
    });
    return { watermarks, crdtHealth };
  };
}
