/**
 * Structured sync-event types for `notecove link` / `notecove sync-agent` observability
 * (Phase C9). Both `SyncAgentBridge` and `RemoteLinkSession` accept an optional `onEvent`
 * callback of this shape so the CLI layer can log handshake/sync-batch/ack/heartbeat/
 * reconnect activity as structured lines instead of the free-text `process.stderr.write`
 * calls this phase replaces.
 *
 * Security constraint (C9, verbatim from the task body): never log or expose the
 * passphrase, recovery key, or derived content key in any status output or log line. No
 * variant below carries a field capable of holding secret material — enforce this for any
 * future variant too, not just by omission today.
 */

export type SyncLinkEvent =
  | { type: 'handshake'; direction: 'sent' | 'received'; sdIds: string[]; peerInstanceId?: string }
  | {
      type: 'sync-batch';
      direction: 'sent' | 'received';
      sdId: string;
      fileCount: number;
      totalBytes: number;
    }
  | {
      type: 'ack';
      direction: 'sent' | 'received';
      sdId: string;
      activitySeq: number;
      deletionSeq: number;
    }
  | { type: 'heartbeat'; direction: 'ping-sent' }
  | {
      type: 'reconnect';
      state: 'connecting' | 'connected' | 'reconnecting' | 'stopped';
      attempt: number;
    }
  | { type: 'initial-sync-complete'; sdId: string }
  | {
      type: 'verify';
      sdId: string;
      classification: 'transient' | 'confirmed';
      added: number;
      removed: number;
      changed: number;
    };

export interface SyncLinkLogger {
  /** `sdId` is only passed by `notecove link --config` (Phase I) — a single-SD `link`
   *  process has no need to tag its own events with an sdId the reader already knows. */
  log(event: SyncLinkEvent & { host?: string; sdId?: string }): void;
}

/** Writes each event as one JSON line to `stream` (default `process.stderr`). */
export function createSyncLinkLogger(
  stream: NodeJS.WritableStream = process.stderr,
  now: () => string = () => new Date().toISOString()
): SyncLinkLogger {
  return {
    log(event) {
      stream.write(JSON.stringify({ ts: now(), ...event }) + '\n');
    },
  };
}
