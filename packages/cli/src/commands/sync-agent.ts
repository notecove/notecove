/**
 * `notecove sync-agent` — a reactive stdio bridge for direct SD access.
 *
 * Reads length-prefixed frames (see `@notecove/shared`'s frame-protocol) from stdin,
 * applies them to a single SD via `SyncAgentBridge`, and writes reply frames to stdout.
 * It has no internal timer: all polling/reconnect/backoff cadence belongs to the caller
 * (`notecove link`, or an operator testing manually over `ssh`). See
 * `sync-agent-bridge.ts`'s class doc comment for outbound batch assembly's design and
 * its remaining scope gap (only `activity/` is scanned so far) and for `deletionSeq`,
 * which is not yet re-derived from applied deletion-log writes.
 */

import os from 'node:os';
import path from 'node:path';
import { Command } from 'commander';
import { encodeFrame, tryDecodeFrame, type Frame } from '@notecove/shared';
import { NodeFileSystemAdapter } from '../sync/node-fs-adapter.js';
import { createProcessSdKeyResolutionIo } from '../sync/process-sd-key-resolution-io.js';
import { processExec } from '../sync/process-exec.js';
import { detectKeystoreProvider } from '../sync/keystore-providers.js';
import { setupSyncAgent } from '../sync/sync-agent-setup.js';
import { createSyncLinkLogger } from '../sync/sync-link-event.js';

interface SyncAgentCliOptions {
  root: string;
  sdId: string;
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
  .requiredOption('--sd-id <id>', "This storage directory's id")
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
  const dbPath = options.dbPath ?? defaultDbPath(options.sdId);
  const disk = new NodeFileSystemAdapter();
  const io = createProcessSdKeyResolutionIo();
  const keystore = detectKeystoreProvider(processExec);

  // stdout carries the wire protocol, so structured events (C9 observability) are
  // logged to stderr instead, same as every other diagnostic in this command.
  const logger = createSyncLinkLogger(process.stderr);

  let bridge;
  try {
    const result = await setupSyncAgent({
      root: options.root,
      sdId: options.sdId,
      dbPath,
      secretOptions: {
        passphraseStdin: options.passphraseStdin,
        recoveryKeyStdin: options.recoveryKeyStdin,
      },
      io,
      keystore,
      disk,
      onEvent: (event) => logger.log(event),
    });
    bridge = result.bridge;
  } catch (err) {
    process.stderr.write(`sync-agent: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }

  await pumpFrames(bridge, process.stdin, process.stdout);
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
      void processBuffered();
    });
    input.on('end', () => {
      void chain.then(() => resolve(), reject);
    });
    input.on('error', reject);
  });
}
