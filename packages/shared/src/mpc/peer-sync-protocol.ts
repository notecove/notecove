import {
  type PeerSyncSession,
  type PeerMessage,
  type ActivityItem,
  type ReceivedUpdate,
  type SyncSessionRecord,
  type PeerSyncDependencies,
  ACTIVITY_LOOKBACK_MS,
} from './types.js';
import { encodePeerMessage, decodePeerMessage, encodeBytes, decodeBytes } from './encoding.js';

const RING_BUFFER_SIZE = 5;

class MessageQueue {
  private readonly queue: PeerMessage[] = [];
  private readonly waiters: Array<(msg: PeerMessage) => void> = [];

  push(msg: PeerMessage): void {
    const waiter = this.waiters.shift();
    if (waiter) {
      waiter(msg);
    } else {
      this.queue.push(msg);
    }
  }

  receive(): Promise<PeerMessage> {
    const queued = this.queue.shift();
    if (queued) return Promise.resolve(queued);
    return new Promise((resolve) => {
      this.waiters.push(resolve);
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

    const errors: string[] = [];
    let peerInstanceId = '';
    let peerHostname = '';
    let itemsExchanged = 0;

    try {
      // Step 1: Handshake (both sides send simultaneously)
      await session.sendMessage(
        encodePeerMessage({
          type: 'handshake',
          instanceId: this.deps.instanceId,
          hostname: this.deps.hostname,
          sdKeys: this.deps.localSdKeys,
          appVersion: this.deps.appVersion,
        })
      );

      const remoteHS = await receiveExpected(queue, 'handshake');
      peerInstanceId = remoteHS.instanceId;
      peerHostname = remoteHS.hostname;

      // Step 2: SD key intersection
      const sharedSdKeys = this.deps.localSdKeys.filter((k) => remoteHS.sdKeys.includes(k));
      if (sharedSdKeys.length === 0) {
        session.close();
        return;
      }

      // Step 3: Trust check and approval
      const existingTrust = await this.deps.trustedPeers.findByInstanceId(remoteHS.instanceId);
      let localApproved: boolean;

      if (existingTrust) {
        localApproved = true;
      } else {
        localApproved = await this.deps.requestApproval({
          instanceId: remoteHS.instanceId,
          hostname: remoteHS.hostname,
          sharedSdKeys,
          appVersion: remoteHS.appVersion,
        });
      }

      await session.sendMessage(
        encodePeerMessage({ type: 'approval_response', approved: localApproved })
      );

      const remoteApproval = await receiveExpected(queue, 'approval_response');

      if (!localApproved || !remoteApproval.approved) {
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

      // Step 4: Activity log exchange (both sides send simultaneously)
      const sinceMs = Date.now() - ACTIVITY_LOOKBACK_MS;
      const localItems = await this.deps.getRecentItems(sharedSdKeys, sinceMs);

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

      const remoteItems: ActivityItem[] = [];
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
        if (!local || local.lastModified < remoteItem.lastModified) candidateKeys.add(key);
      }
      for (const [key, localItem] of localItemMap) {
        const remote = remoteItemMap.get(key);
        if (!remote || remote.lastModified < localItem.lastModified) candidateKeys.add(key);
      }

      const parsedCandidates = [...candidateKeys].map((key) => {
        const [itemType, itemId] = key.split(':') as [string, string];
        return { itemType: itemType as ActivityItem['itemType'], itemId };
      });

      // Step 6: State vector exchange — send ours, then receive theirs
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

      const remoteStateVectors = new Map<string, Uint8Array>();
      while (true) {
        const msg = await receiveExpected(queue, 'state_vector_response', 'state_vectors_done');
        if (msg.type === 'state_vectors_done') break;
        remoteStateVectors.set(`${msg.itemType}:${msg.itemId}`, decodeBytes(msg.stateVector));
      }

      // Step 7: Missing update transfer — send to remote what they're missing; receive what we're missing
      const updatesSent: ReceivedUpdate[] = [];
      for (const { itemType, itemId } of parsedCandidates) {
        const remoteSv = remoteStateVectors.get(`${itemType}:${itemId}`);
        if (!remoteSv) continue; // remote doesn't have this item's state vector; skip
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

      // Receive updates from remote and apply them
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
      errors.push(err instanceof Error ? err.message : String(err));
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
