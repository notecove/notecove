import {
  type PeerSyncSession,
  type PeerMessage,
  type ActivityItem,
  type ReceivedUpdate,
  type SyncSessionRecord,
  type PeerSyncDependencies,
} from './types.js';
import { encodePeerMessage, decodePeerMessage, encodeBytes, decodeBytes } from './encoding.js';

const RING_BUFFER_SIZE = 5;
const LOCAL_PROTOCOL_VERSION = 2;

class SessionClosedError extends Error {
  constructor() {
    super('Session closed');
  }
}

class MessageQueue {
  private readonly queue: PeerMessage[] = [];
  private readonly waiters: Array<(msg: PeerMessage | null) => void> = [];
  private closeError: SessionClosedError | null = null;

  push(msg: PeerMessage): void {
    const waiter = this.waiters.shift();
    if (waiter) {
      waiter(msg);
    } else {
      this.queue.push(msg);
    }
  }

  close(): void {
    this.closeError = new SessionClosedError();
    while (this.waiters.length > 0) {
      const waiter = this.waiters.shift();
      if (waiter) {
        waiter(null);
      }
    }
  }

  receive(): Promise<PeerMessage> {
    if (this.closeError && this.queue.length === 0) {
      return Promise.reject(this.closeError);
    }
    const queued = this.queue.shift();
    if (queued) return Promise.resolve(queued);
    return new Promise((resolve, reject) => {
      this.waiters.push((msg) => {
        if (msg === null) {
          reject(this.closeError ?? new Error('Session closed'));
        } else {
          resolve(msg);
        }
      });
    });
  }
}

async function receiveExpected<T extends PeerMessage['type']>(
  queue: MessageQueue,
  ...types: T[]
): Promise<Extract<PeerMessage, { type: T }>> {
  const msg = await queue.receive();
  if (!types.includes(msg.type as T)) {
    throw new Error(`Expected message type ${types.join('|')}, got ${msg.type}`);
  }
  return msg as Extract<PeerMessage, { type: T }>;
}

export class PeerSyncProtocol {
  private readonly ringBuffer: SyncSessionRecord[] = [];

  constructor(private readonly deps: PeerSyncDependencies) {}

  getRecentSessions(): SyncSessionRecord[] {
    return [...this.ringBuffer];
  }

  async run(session: PeerSyncSession): Promise<void> {
    const queue = new MessageQueue();
    session.onMessage((data) => queue.push(decodePeerMessage(data)));
    session.onClose(() => queue.close());

    const errors: string[] = [];
    let peerInstanceId = '';
    let peerHostname = '';
    let itemsExchanged = 0;

    try {
      // Step 1: Handshake (both sides send simultaneously)
      console.log('[MPC proto] sending handshake, localSdKeys=', this.deps.localSdKeys);
      await session.sendMessage(
        encodePeerMessage({
          type: 'handshake',
          instanceId: this.deps.instanceId,
          hostname: this.deps.hostname,
          sdKeys: this.deps.localSdKeys,
          appVersion: this.deps.appVersion,
          protocolVersion: LOCAL_PROTOCOL_VERSION,
        })
      );
      console.log('[MPC proto] handshake sent, waiting for remote handshake…');

      const remoteHS = await receiveExpected(queue, 'handshake');
      peerInstanceId = remoteHS.instanceId;
      peerHostname = remoteHS.hostname;
      const negotiatedVersion = Math.min(LOCAL_PROTOCOL_VERSION, remoteHS.protocolVersion ?? 1);
      console.log(
        '[MPC proto] received remote handshake from',
        remoteHS.hostname,
        'sdKeys=',
        remoteHS.sdKeys
      );

      // Step 2: SD key intersection
      const sharedSdKeys = this.deps.localSdKeys.filter((k) => remoteHS.sdKeys.includes(k));
      console.log('[MPC proto] sharedSdKeys=', sharedSdKeys);
      if (sharedSdKeys.length === 0) {
        console.log('[MPC proto] no shared SD keys — closing');
        session.close();
        return;
      }

      this.deps.onProgress?.({ type: 'handshaking' });

      // Step 3: Trust check and approval
      console.log('[MPC proto] checking trust for', remoteHS.instanceId);
      const existingTrust = await this.deps.trustedPeers.findByInstanceId(remoteHS.instanceId);
      let localApproved: boolean;

      if (existingTrust) {
        console.log('[MPC proto] peer already trusted');
        localApproved = true;
      } else {
        console.log('[MPC proto] unknown peer — requesting approval');
        localApproved = await this.deps.requestApproval({
          instanceId: remoteHS.instanceId,
          hostname: remoteHS.hostname,
          sharedSdKeys,
          appVersion: remoteHS.appVersion,
        });
      }

      console.log('[MPC proto] localApproved=', localApproved, '— sending approval_response');
      await session.sendMessage(
        encodePeerMessage({ type: 'approval_response', approved: localApproved })
      );

      console.log('[MPC proto] waiting for remote approval_response…');
      const remoteApproval = await receiveExpected(queue, 'approval_response');
      console.log('[MPC proto] remoteApproval=', remoteApproval.approved);

      if (!localApproved || !remoteApproval.approved) {
        console.log(
          '[MPC proto] approval denied (local=%s remote=%s) — closing',
          localApproved,
          remoteApproval.approved
        );
        session.close();
        return;
      }

      // Persist trust if newly approved
      if (!existingTrust) {
        await this.deps.trustedPeers.add({
          instanceId: remoteHS.instanceId,
          deviceName: remoteHS.hostname,
          sharedSdKeys,
          approvedAt: Date.now(),
        });
      }

      this.deps.onProgress?.({ type: 'exchangingLogs' });

      // Step 4: Full item catalog exchange (both sides send simultaneously)
      const localItems = await this.deps.getRecentItems(sharedSdKeys, 0);
      const remoteItems: ActivityItem[] = [];

      if (negotiatedVersion >= 2) {
        await session.sendMessage(
          encodePeerMessage({ type: 'activity_entries_batch', entries: localItems })
        );
        const batchMsg = await receiveExpected(queue, 'activity_entries_batch');
        remoteItems.push(...batchMsg.entries);
      } else {
        for (const item of localItems) {
          await session.sendMessage(
            encodePeerMessage({
              type: 'activity_entry',
              itemType: item.itemType,
              itemId: item.itemId,
              lastModified: item.lastModified,
              sdKey: item.sdKey,
            })
          );
        }
        await session.sendMessage(encodePeerMessage({ type: 'activity_end' }));
        while (true) {
          const msg = await receiveExpected(queue, 'activity_entry', 'activity_end');
          if (msg.type === 'activity_end') break;
          remoteItems.push({
            itemType: msg.itemType,
            itemId: msg.itemId,
            lastModified: msg.lastModified,
            sdKey: msg.sdKey,
          });
        }
      }

      // Step 4.5: Full DB record catalog exchange — both sides send simultaneously
      const localCatalog = await this.deps.getCatalogRecords(sharedSdKeys);

      if (negotiatedVersion >= 2) {
        await session.sendMessage(
          encodePeerMessage({ type: 'records_batch', records: localCatalog })
        );
        const batchMsg = await receiveExpected(queue, 'records_batch');
        for (const record of batchMsg.records) {
          await this.deps.upsertRecord(record);
        }
      } else {
        for (const record of localCatalog) {
          await session.sendMessage(encodePeerMessage({ type: 'record_entry', record }));
        }
        await session.sendMessage(encodePeerMessage({ type: 'records_done' }));
        while (true) {
          const msg = await receiveExpected(queue, 'record_entry', 'records_done');
          if (msg.type === 'records_done') break;
          await this.deps.upsertRecord(msg.record);
        }
      }

      // Step 5: Candidate diffing
      const localItemMap = new Map<string, ActivityItem>(
        localItems.map((i) => [`${i.itemType}:${i.itemId}`, i])
      );
      const remoteItemMap = new Map<string, ActivityItem>(
        remoteItems.map((i) => [`${i.itemType}:${i.itemId}`, i])
      );

      const candidateKeys = new Set<string>();
      for (const [key, remoteItem] of remoteItemMap) {
        const local = localItemMap.get(key);
        if (!local || local.lastModified <= remoteItem.lastModified) candidateKeys.add(key);
      }
      for (const [key, localItem] of localItemMap) {
        const remote = remoteItemMap.get(key);
        if (!remote || remote.lastModified <= localItem.lastModified) candidateKeys.add(key);
      }

      const parsedCandidates = [...candidateKeys].map((key) => {
        const [itemType, itemId] = key.split(':') as [string, string];
        return { itemType: itemType as ActivityItem['itemType'], itemId };
      });

      const total = parsedCandidates.length;
      this.deps.onProgress?.({ type: 'syncing', candidateCount: total, current: 0 });

      // Step 6: State vector exchange — compute ours (with progress), send, receive theirs
      const remoteStateVectors = new Map<string, Uint8Array>();

      if (negotiatedVersion >= 2) {
        const localVectors = [];
        for (let i = 0; i < parsedCandidates.length; i++) {
          const candidate = parsedCandidates[i];
          if (!candidate) continue;
          const { itemType, itemId } = candidate;
          const sv = await this.deps.getStateVector(itemType, itemId);
          if (sv) localVectors.push({ itemType, itemId, stateVector: encodeBytes(sv) });
          this.deps.onProgress?.({ type: 'syncing', candidateCount: total, current: i + 1 });
        }
        await session.sendMessage(
          encodePeerMessage({ type: 'state_vectors_batch', vectors: localVectors })
        );
        const batchMsg = await receiveExpected(queue, 'state_vectors_batch');
        for (const entry of batchMsg.vectors) {
          remoteStateVectors.set(
            `${entry.itemType}:${entry.itemId}`,
            decodeBytes(entry.stateVector)
          );
        }
      } else {
        for (const { itemType, itemId } of parsedCandidates) {
          const sv = await this.deps.getStateVector(itemType, itemId);
          if (sv) {
            await session.sendMessage(
              encodePeerMessage({
                type: 'state_vector_response',
                itemType,
                itemId,
                stateVector: encodeBytes(sv),
              })
            );
          }
        }
        await session.sendMessage(encodePeerMessage({ type: 'state_vectors_done' }));
        while (true) {
          const msg = await receiveExpected(queue, 'state_vector_response', 'state_vectors_done');
          if (msg.type === 'state_vectors_done') break;
          remoteStateVectors.set(`${msg.itemType}:${msg.itemId}`, decodeBytes(msg.stateVector));
        }
      }

      // Step 7: Missing update transfer
      if (negotiatedVersion >= 2) {
        // Compute all missing updates with progress, then send as one batch.
        const allUpdates: Array<{
          itemType: ActivityItem['itemType'];
          itemId: string;
          senderInstanceId: string;
          senderSequence: number;
          updateData: Uint8Array;
        }> = [];
        for (let i = 0; i < parsedCandidates.length; i++) {
          this.deps.onProgress?.({ type: 'computing', current: i, total });
          const candidate = parsedCandidates[i];
          if (!candidate) continue;
          const { itemType, itemId } = candidate;
          const remoteSv = remoteStateVectors.get(`${itemType}:${itemId}`) ?? new Uint8Array(0);
          const missing = await this.deps.computeMissingUpdates(itemType, itemId, remoteSv);
          for (const update of missing) allUpdates.push({ itemType, itemId, ...update });
        }
        this.deps.onProgress?.({ type: 'computing', current: total, total });

        await session.sendMessage(
          encodePeerMessage({
            type: 'update_data_batch',
            updates: allUpdates.map((u) => ({
              itemType: u.itemType,
              itemId: u.itemId,
              senderInstanceId: u.senderInstanceId,
              senderSequence: u.senderSequence,
              updateData: encodeBytes(u.updateData),
            })),
          })
        );

        // Receive peer's batch and apply. A SessionClosedError means the peer disconnected
        // after finishing — the queue still holds the message (TypeScript queue doesn't clear
        // on close), so this is only triggered if the peer truly sent nothing.
        try {
          const batchMsg = await receiveExpected(queue, 'update_data_batch');
          for (const entry of batchMsg.updates) {
            await this.deps.applyUpdate({
              itemType: entry.itemType,
              itemId: entry.itemId,
              senderInstanceId: entry.senderInstanceId,
              senderSequence: entry.senderSequence,
              updateData: decodeBytes(entry.updateData),
            });
          }
          itemsExchanged = allUpdates.length + batchMsg.updates.length;
        } catch (err) {
          if (!(err instanceof SessionClosedError)) throw err;
          itemsExchanged = allUpdates.length;
        }
      } else {
        // v1: per-item update_data + sync_complete
        const updatesSent: ReceivedUpdate[] = [];
        for (const { itemType, itemId } of parsedCandidates) {
          const remoteSv = remoteStateVectors.get(`${itemType}:${itemId}`) ?? new Uint8Array(0);
          const missing = await this.deps.computeMissingUpdates(itemType, itemId, remoteSv);
          for (const update of missing) {
            await session.sendMessage(
              encodePeerMessage({
                type: 'update_data',
                itemType,
                itemId,
                senderInstanceId: update.senderInstanceId,
                senderSequence: update.senderSequence,
                updateData: encodeBytes(update.updateData),
              })
            );
            updatesSent.push({ itemType, itemId, ...update });
          }
        }
        await session.sendMessage(
          encodePeerMessage({ type: 'sync_complete', itemCount: updatesSent.length })
        );
        try {
          while (true) {
            const msg = await receiveExpected(queue, 'update_data', 'sync_complete');
            if (msg.type === 'sync_complete') {
              itemsExchanged = msg.itemCount + updatesSent.length;
              break;
            }
            await this.deps.applyUpdate({
              itemType: msg.itemType,
              itemId: msg.itemId,
              senderInstanceId: msg.senderInstanceId,
              senderSequence: msg.senderSequence,
              updateData: decodeBytes(msg.updateData),
            });
          }
        } catch (err) {
          if (!(err instanceof SessionClosedError)) throw err;
        }
      }
    } catch (err) {
      errors.push(err instanceof Error ? (err.stack ?? err.message) : String(err));
    } finally {
      session.close();
      const record: SyncSessionRecord = {
        timestamp: Date.now(),
        peerInstanceId,
        peerHostname,
        itemsExchanged,
        errors,
      };
      this.ringBuffer.push(record);
      if (this.ringBuffer.length > RING_BUFFER_SIZE) {
        this.ringBuffer.shift();
      }
      this.deps.onSessionComplete?.(record);
    }
  }
}
