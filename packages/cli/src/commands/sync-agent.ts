/**
 * `notecove sync-agent` — a reactive stdio bridge for direct SD access.
 *
 * Reads length-prefixed frames (see `@notecove/shared`'s frame-protocol) from stdin,
 * applies them to a single SD via `SyncAgentBridge`, and writes reply frames to stdout.
 * It has no internal timer of its own: all polling/reconnect/backoff cadence belongs to
 * the caller (`notecove link`, or an operator testing manually over `ssh`). See
 * `sync-agent-bridge.ts`'s class doc comment for outbound batch assembly's design and
 * its remaining scope gap (only `activity/` is scanned so far) and for `deletionSeq`,
 * which is not yet re-derived from applied deletion-log writes.
 *
 * Phase E's file-watch-triggered proactive push (`attachProactivePush`, below) is the
 * one exception to "no internal timer": it watches this SD's own activity-log directory
 * and, on a local change, synthesizes a `sync-request` into the bridge and writes
 * whatever it replies with straight to stdout — on its own initiative, not in response
 * to any inbound frame. This still isn't a timer/cadence of this command's own; it's
 * reacting to local fs changes exactly the way it already reacts to inbound frames, just
 * from a second source.
 */

import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { Command } from 'commander';
import type Database from 'better-sqlite3';
import {
  encodeFrame,
  tryDecodeFrame,
  type Frame,
  createProcessSdKeyResolutionIo,
  processExec,
  detectKeystoreProvider,
} from '@notecove/shared';
import { NodeFileSystemAdapter } from '../sync/node-fs-adapter.js';
import { setupSyncAgent } from '../sync/sync-agent-setup.js';
import { makeDiagnosticResponder } from '../sync/diagnostic-responder.js';
import { createSyncLinkLogger } from '../sync/sync-link-event.js';
import { watchActivityLog, type ActivityLogWatcherHandle } from '../sync/activity-log-watcher.js';

interface SyncAgentCliOptions {
  root: string;
  sdId?: string;
  dbPath?: string;
  passphraseStdin?: boolean;
  recoveryKeyStdin?: boolean;
}

function defaultDbPath(sdId: string): string {
  return path.join(os.homedir(), '.notecove', 'sync-agent', `${sdId}.sqlite`);
}

export const syncAgentCommand = new Command('sync-agent')
  .description(
    'Reactive stdio bridge for direct storage-directory access, used by `notecove link` (and manual testing over ssh/pipes)'
  )
  .requiredOption('--root <path>', 'Path to the storage directory on local disk')
  .option(
    '--sd-id <id>',
    "This storage directory's id; if omitted, read from the SD_ID file in --root"
  )
  .option(
    '--db-path <path>',
    'Local sqlite file for watermark/identity state (default: ~/.notecove/sync-agent/<sd-id>.sqlite)'
  )
  .option(
    '--passphrase-stdin',
    'Read the SD passphrase from stdin (one line) before frame traffic begins'
  )
  .option(
    '--recovery-key-stdin',
    'Read the SD recovery key from stdin (one line) before frame traffic begins'
  )
  .action(async (options: SyncAgentCliOptions) => {
    await runSyncAgent(options);
  });

async function runSyncAgent(options: SyncAgentCliOptions): Promise<void> {
  let sdId = options.sdId;
  if (!sdId) {
    try {
      sdId = fs.readFileSync(path.join(options.root, 'SD_ID'), 'utf8').trim();
    } catch {
      sdId = '';
    }
  }
  if (!sdId) {
    process.stderr.write(
      'sync-agent: --sd-id is required (or an SD_ID file must exist in --root)\n'
    );
    process.exit(1);
  }
  const dbPath = options.dbPath ?? defaultDbPath(sdId);
  const disk = new NodeFileSystemAdapter();
  const io = createProcessSdKeyResolutionIo();
  const keystore = detectKeystoreProvider(processExec);

  // stdout carries the wire protocol, so structured events (C9 observability) are
  // logged to stderr instead, same as every other diagnostic in this command.
  const logger = createSyncLinkLogger(process.stderr);

  let bridge;
  let db: InstanceType<typeof Database> | undefined;
  try {
    const secretOptions = {
      passphraseStdin: options.passphraseStdin,
      recoveryKeyStdin: options.recoveryKeyStdin,
    };
    const result = await setupSyncAgent({
      root: options.root,
      sdId,
      dbPath,
      secretOptions,
      io,
      keystore,
      disk,
      onEvent: (event) => logger.log(event),
      // gh#111 Phase 5: answers a `diagnostic-request` from the `notecove link` side of a
      // CONFIRMED verify mismatch with this side's own watermarks/crdt-health. No raw
      // passphrase is forwarded to `runCrdtHealth` here -- `passphraseStdin`/
      // `recoveryKeyStdin` are consumed into derived key material by `resolveSdSecret`
      // and never retained as plaintext, so an encrypted SD's crdt-health call fails
      // closed (captured as a descriptive error string, never fatal) rather than
      // re-prompting mid-sync. `db` is assigned by the time this callback can ever
      // actually fire (only once `setupSyncAgent` has returned and frame traffic begins).
      onDiagnosticRequest: (reqSdId) =>
        makeDiagnosticResponder({ disk, root: options.root, db: db!, secretOptions, io, keystore })(
          reqSdId
        ),
    });
    bridge = result.bridge;
    db = result.db;
  } catch (err) {
    process.stderr.write(`sync-agent: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }

  const activityWatcher = attachProactivePush(
    bridge,
    sdId,
    path.join(options.root, 'activity'),
    process.stdout
  );
  try {
    await pumpFrames(bridge, process.stdin, process.stdout);
  } finally {
    activityWatcher.close();
  }
}

/**
 * Feeds decoded frames from `input` to `bridge.handleFrame`, writing encoded replies to
 * `output`. Buffers across chunk boundaries since a single `data` event is not
 * guaranteed to contain a whole frame (or may contain several).
 */
export function pumpFrames(
  bridge: { handleFrame(frame: Frame): Promise<Frame[]> },
  input: NodeJS.ReadableStream,
  output: NodeJS.WritableStream
): Promise<void> {
  return new Promise((resolve, reject) => {
    let buffer = Buffer.alloc(0);
    let chain = Promise.resolve();

    const processBuffered = (): Promise<void> => {
      chain = chain.then(async () => {
        for (;;) {
          let decoded;
          try {
            decoded = tryDecodeFrame(buffer, 0);
          } catch (err) {
            reject(err instanceof Error ? err : new Error(String(err)));
            return;
          }
          if (!decoded) return;
          buffer = buffer.subarray(decoded.bytesRead);

          const replies = await bridge.handleFrame(decoded.frame);
          for (const reply of replies) {
            output.write(encodeFrame(reply.header, reply.payload));
          }
        }
      });
      return chain;
    };

    input.on('data', (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      // Attach a handler synchronously so `chain`'s rejection is never transiently
      // "unhandled" in Node's eyes (gh#111 Phase 3 crash containment) -- the real
      // rejection is still surfaced below via `input.on('end', ...)`'s `chain.then(...)`,
      // preserving pumpFrames's existing reject-on-bad-frame contract.
      processBuffered().catch(() => undefined);
    });
    input.on('end', () => {
      void chain.then(() => resolve(), reject);
    });
    input.on('error', reject);
  });
}

/**
 * Phase E: watches this SD's own `activity/` directory and, on a detected local change,
 * synthesizes a `sync-request` into `bridge` and writes whatever frames it replies with
 * straight to `output` — the same reaction `pumpFrames` already gives an inbound
 * `sync-request` from the remote, just triggered locally instead of over the wire. This
 * is what lets a local write become visible to the other side without waiting for its
 * next poll tick.
 */
export function attachProactivePush(
  bridge: { handleFrame(frame: Frame): Promise<Frame[]> },
  sdId: string,
  activityLogDir: string,
  output: NodeJS.WritableStream,
  options?: { debounceMs?: number }
): ActivityLogWatcherHandle {
  return watchActivityLog(
    activityLogDir,
    () => {
      void bridge
        .handleFrame({ header: { type: 'sync-request', sdId }, payload: new Uint8Array(0) })
        .then((replies) => {
          for (const reply of replies) {
            output.write(encodeFrame(reply.header, reply.payload));
          }
        })
        .catch((err: unknown) => {
          process.stderr.write(
            `sync-agent: error handling fs-watch-triggered sync-request for ${sdId}: ${
              err instanceof Error ? err.message : String(err)
            }\n`
          );
        });
    },
    options
  );
}
