/**
 * The piece of gh#111 Phase 5 that fires when `VerifyMonitor` calls `onConfirmed`: fetch
 * both sides' diagnostics (this side's own, via `localDiagnostics`/`makeDiagnosticResponder`;
 * the peer's, via a `diagnostic-request`/`diagnostic-response` round trip) and hand it all
 * to `writeVerifyBundle`. Kept separate from `createRemoteLinkSession`'s wiring so the
 * payload-slicing and error-handling logic here has its own direct unit tests instead of
 * needing a full wire-level `verify-request`/recheck/confirm simulation to exercise.
 */

import type { ManifestDiff, SdManifest } from './sd-manifest.js';
import type { DiagnosticResponseHeader } from './sync-protocol.js';
import type { SdStatusReport } from './link-status.js';
import { writeVerifyBundle } from './verify-bundle.js';

export interface DiagnosticBundleTriggerOptions {
  sdId: string;
  verifyBundleDir: string;
  /** This side's own watermarks + crdt-health, e.g. `makeDiagnosticResponder({...})`. */
  localDiagnostics: (sdId: string) => Promise<{ watermarks: SdStatusReport; crdtHealth: string }>;
  /** Sends a `diagnostic-request` for `paths` and resolves with the peer's reply, e.g. `DiagnosticRequestCorrelator.request`. */
  sendDiagnosticRequest: (
    paths: string[]
  ) => Promise<{ header: DiagnosticResponseHeader; payload: Uint8Array }>;
  /** Reads a mismatched path's PHYSICAL bytes from the local SD. */
  readLocalFile: (path: string) => Promise<Uint8Array>;
  /** Called instead of throwing, since the caller (`VerifyMonitor.onConfirmed`) is a synchronous, fire-and-forget hook. */
  onError: (err: unknown) => void;
}

function sliceResponsePayload(
  header: DiagnosticResponseHeader,
  payload: Uint8Array
): Map<string, Uint8Array> {
  const byPath = new Map<string, Uint8Array>();
  let offset = 0;
  for (const file of header.files) {
    byPath.set(file.path, payload.subarray(offset, offset + file.len));
    offset += file.len;
  }
  return byPath;
}

/**
 * Returns the function to pass as `VerifyMonitor`'s `onConfirmed` (or to call from
 * within it): on a CONFIRMED mismatch, fetches both sides' diagnostics in parallel and
 * writes a `writeVerifyBundle` bundle into `options.verifyBundleDir`. Failures (peer
 * unreachable, timed out, etc.) go to `options.onError` rather than throwing, since
 * `onConfirmed` itself must stay synchronous.
 */
export function handleConfirmedMismatch(
  options: DiagnosticBundleTriggerOptions
): (diff: ManifestDiff, local: SdManifest, remote: SdManifest) => void {
  return (diff, local, remote) => {
    void (async () => {
      const paths = [...new Set([...diff.added, ...diff.removed, ...diff.changed])].sort();
      const [localDiag, diagResponse] = await Promise.all([
        options.localDiagnostics(options.sdId),
        options.sendDiagnosticRequest(paths),
      ]);
      const { header, payload } = diagResponse;
      const remoteBytes = sliceResponsePayload(header, payload);

      await writeVerifyBundle({
        sdId: options.sdId,
        diff,
        localManifest: local,
        remoteManifest: remote,
        localWatermarks: localDiag.watermarks,
        remoteWatermarks: header.watermarks,
        localCrdtHealth: localDiag.crdtHealth,
        remoteCrdtHealth: header.crdtHealth,
        readLocalFile: options.readLocalFile,
        readRemoteFile: (path) => {
          const bytes = remoteBytes.get(path);
          if (!bytes) {
            throw new Error(
              `diagnostic-response for sd ${options.sdId} is missing bytes for ${path}`
            );
          }
          return Promise.resolve(bytes);
        },
        outputDir: options.verifyBundleDir,
      });
    })().catch(options.onError);
  };
}
