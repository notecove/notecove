import { ipcMain, BrowserWindow } from 'electron';
import * as Y from 'yjs';
import type { CRDTManager } from '../crdt/types';
import type { DatabaseAdapter } from '@notecove/shared';
import {
  PeerSyncProtocol,
  type PeerSyncDependencies,
  type ActivityItem,
  type CatalogRecord,
  type TrustedPeer,
  type MissingUpdate,
  type ReceivedUpdate,
  type PeerInfo,
  generateBase32Id,
} from '@notecove/shared';
import { MCPeerSyncSession } from './mc-peer-sync-session';
import { getCatalogRecords, upsertRecord } from './mpc-catalog-store';
import type { NearbySyncState } from '../ipc/contract';
import { TrustedPeersRepository } from '../database/trusted-peers-repository';
import { PeerPendingUpdatesRepository } from '../database/peer-pending-updates-repository';

interface MpcHandlerDeps {
  adapter: DatabaseAdapter;
  crdtManager: CRDTManager;
  instanceId: string;
  hostname: string;
  appVersion: string;
  broadcastToAll(channel: string, ...args: unknown[]): void;
}

const APPROVAL_TIMEOUT_MS = 30_000;

export class MpcIpcHandler {
  private readonly trustedPeers: TrustedPeersRepository;
  private readonly peerPendingUpdates: PeerPendingUpdatesRepository;
  private protocol: PeerSyncProtocol | null = null;
  private isSyncing = false;
  /** Currently-running MCPeerSyncSession inside runSyncLoop — tracked so it can be cancelled */
  private syncLoopSession: MCPeerSyncSession | null = null;

  /** Active discovery session for the Sync Nearby UI flow */
  private discoverySession: MCPeerSyncSession | null = null;

  private readonly pendingApprovals = new Map<string, (approved: boolean) => void>();

  private currentNearbyState: NearbySyncState = { status: 'idle' };

  constructor(private readonly deps: MpcHandlerDeps) {
    this.trustedPeers = new TrustedPeersRepository(deps.adapter);
    this.peerPendingUpdates = new PeerPendingUpdatesRepository(deps.adapter);
  }

  register(): void {
    ipcMain.handle('mpc:isAvailable', () => MCPeerSyncSession.isAvailable());

    ipcMain.handle('mpc:getCurrentState', () => this.currentNearbyState);

    ipcMain.handle('mpc:startSync', () => {
      if (!MCPeerSyncSession.isAvailable()) throw new Error('MPC not available on this platform');
      // Stop any active discovery session first — they conflict at the MPC transport layer
      if (this.discoverySession) {
        this.discoverySession.close();
        this.discoverySession = null;
        this.broadcastNearbyState({ status: 'idle' });
      }
      if (this.isSyncing) return;
      this.isSyncing = true;
      this.setSyncStatus(true);
      this.runSyncLoop().catch((err: unknown) => {
        console.error('[MPC] Sync loop error:', err);
        this.isSyncing = false;
        this.setSyncStatus(false);
      });
    });

    ipcMain.handle('mpc:stopSync', () => {
      this.isSyncing = false;
      this.protocol = null;
      this.syncLoopSession?.close();
      this.syncLoopSession = null;
      this.setSyncStatus(false);
      this.broadcastNearbyState({ status: 'idle' });
    });

    ipcMain.handle('mpc:getTrustedPeers', () => this.trustedPeers.listAll());

    ipcMain.handle('mpc:removeTrustedPeer', async (_event, instanceId: string) => {
      await this.trustedPeers.remove(instanceId);
    });

    // Discovery flow (Sync Nearby UI)
    ipcMain.handle('mpc:startDiscovery', () => {
      // Stop the background sync loop if running — it conflicts at the MPC transport layer
      // (two sessions from the same host advertising the same service type confuse remote peers)
      if (this.isSyncing) {
        console.log('[MPC] startDiscovery: stopping background sync loop before discovery');
        this.isSyncing = false;
        this.protocol = null;
        this.syncLoopSession?.close();
        this.syncLoopSession = null;
        this.setSyncStatus(false);
      }
      this.discoverySession?.close();
      this.discoverySession = new MCPeerSyncSession(this.deps.hostname);
      this.broadcastNearbyState({ status: 'discovering' });

      this.discoverySession.startDiscovery({
        onPeerFound: (peerId: string) => {
          console.log('[MPC] IPC: onPeerFound ->', peerId);
          this.deps.broadcastToAll('mpc:peerDiscovered', peerId, peerId);
        },
        onPeerLost: (peerId: string) => {
          console.log('[MPC] IPC: onPeerLost ->', peerId);
          this.deps.broadcastToAll('mpc:peerLost', peerId);
        },
        onConnected: (peerId: string) => {
          console.log(
            '[MPC] IPC: onConnected ->',
            peerId,
            '— broadcasting connecting + starting protocol'
          );
          this.broadcastNearbyState({ status: 'connecting', peerName: peerId });
          const session = this.discoverySession;
          if (!session) {
            console.warn('[MPC] IPC: onConnected — discoverySession is null, aborting protocol');
            return;
          }
          this.runDiscoveryProtocol(session, peerId).catch((err: unknown) => {
            const msg = err instanceof Error ? err.message : String(err);
            console.error('[MPC] IPC: runDiscoveryProtocol failed:', msg);
            this.broadcastNearbyState({ status: 'failed', error: msg });
          });
        },
      });
    });

    ipcMain.handle('mpc:invitePeer', (_event, peerId: string) => {
      this.discoverySession?.invitePeer(peerId);
    });

    ipcMain.handle('mpc:cancelDiscovery', () => {
      this.discoverySession?.close();
      this.discoverySession = null;
      this.broadcastNearbyState({ status: 'idle' });
    });

    ipcMain.on('mpc:approvalResponse', (_event, peerId: string, approved: boolean) => {
      const resolver = this.pendingApprovals.get(peerId);
      if (resolver) {
        this.pendingApprovals.delete(peerId);
        resolver(approved);
      }
    });

    // Test-mode mock helpers (only available when TEST_MPC_MOCK=1)
    if (process.env['TEST_MPC_MOCK'] === '1') {
      ipcMain.handle('mpc:testMockPeerFound', (_event, peerId: string, displayName: string) => {
        this.deps.broadcastToAll('mpc:peerDiscovered', peerId, displayName);
      });

      ipcMain.handle(
        'mpc:testMockConnectAndSync',
        (_event, peerName: string, itemsExchanged: number) => {
          const states: NearbySyncState[] = [
            { status: 'connecting', peerName },
            { status: 'handshaking', peerName },
            { status: 'exchangingLogs', peerName },
            { status: 'syncing', peerName, candidateCount: itemsExchanged, current: 0 },
            { status: 'done', peerName, itemsExchanged },
          ];
          let i = 0;
          const fire = (): void => {
            if (i < states.length) {
              this.broadcastNearbyState(states[i]!);
              i++;
              setTimeout(fire, 30);
            }
          };
          fire();
        }
      );

      ipcMain.handle('mpc:testMockFireState', (_event, state: NearbySyncState) => {
        this.broadcastNearbyState(state);
      });
    }
  }

  unregister(): void {
    ipcMain.removeHandler('mpc:isAvailable');
    ipcMain.removeHandler('mpc:getCurrentState');
    ipcMain.removeHandler('mpc:startSync');
    ipcMain.removeHandler('mpc:stopSync');
    ipcMain.removeHandler('mpc:getTrustedPeers');
    ipcMain.removeHandler('mpc:removeTrustedPeer');
    ipcMain.removeHandler('mpc:startDiscovery');
    ipcMain.removeHandler('mpc:invitePeer');
    ipcMain.removeHandler('mpc:cancelDiscovery');
    if (process.env['TEST_MPC_MOCK'] === '1') {
      ipcMain.removeHandler('mpc:testMockPeerFound');
      ipcMain.removeHandler('mpc:testMockConnectAndSync');
      ipcMain.removeHandler('mpc:testMockFireState');
    }
    ipcMain.removeAllListeners('mpc:approvalResponse');
  }

  private broadcastNearbyState(state: NearbySyncState): void {
    console.log('[MPC] broadcastNearbyState:', JSON.stringify(state));
    this.currentNearbyState = state;
    this.deps.broadcastToAll('mpc:nearbyStateChanged', state);
  }

  private setSyncStatus(isSyncing: boolean): void {
    this.deps.broadcastToAll('mpc:syncStatusChanged', isSyncing);
  }

  private async runDiscoveryProtocol(session: MCPeerSyncSession, peerName: string): Promise<void> {
    console.log('[MPC] runDiscoveryProtocol: fetching SD keys');
    const deps = this.buildStaticPeerSyncDeps();
    const localSdKeys = await this.fetchLocalSdKeys();
    console.log(
      '[MPC] runDiscoveryProtocol: localSdKeys=',
      localSdKeys,
      'starting protocol with',
      peerName
    );
    // Test hook: insert a configurable delay before the protocol starts so that
    // tests with tight timing (e.g. disconnect-mid-protocol) have a reliable window
    // to cancel the session.  Set TEST_MPC_PROTOCOL_DELAY_MS=<ms> on the instance.
    const testDelayMs = parseInt(process.env['TEST_MPC_PROTOCOL_DELAY_MS'] ?? '0', 10);
    if (testDelayMs > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, testDelayMs));
    }
    const protocol = new PeerSyncProtocol({
      ...deps,
      localSdKeys,
      onProgress: (progress) => {
        console.log('[MPC] protocol onProgress:', progress.type);
        switch (progress.type) {
          case 'handshaking':
            this.broadcastNearbyState({ status: 'handshaking', peerName });
            break;
          case 'exchangingLogs':
            this.broadcastNearbyState({ status: 'exchangingLogs', peerName });
            break;
          case 'syncing':
            this.broadcastNearbyState({
              status: 'syncing',
              peerName,
              candidateCount: progress.candidateCount,
              current: progress.current,
            });
            break;
          case 'computing':
            this.broadcastNearbyState({
              status: 'computing',
              peerName,
              current: progress.current,
              total: progress.total,
            });
            break;
        }
      },
      onSessionComplete: (record) => {
        console.log(
          '[MPC] protocol onSessionComplete: itemsExchanged=',
          record.itemsExchanged,
          'errors=',
          record.errors
        );
        this.discoverySession = null;
        if (record.errors.length > 0) {
          this.broadcastNearbyState({ status: 'failed', error: record.errors[0]! });
        } else {
          this.broadcastNearbyState({
            status: 'done',
            peerName,
            itemsExchanged: record.itemsExchanged,
          });
        }
      },
    });

    await protocol.run(session);
  }

  private async fetchLocalSdKeys(): Promise<string[]> {
    const rows = await this.deps.adapter.all<{ id: string }>(`SELECT id FROM storage_dirs`, []);
    return rows.map((r) => r.id);
  }

  private async runSyncLoop(): Promise<void> {
    const deps = this.buildStaticPeerSyncDeps();

    // Use a mutable deps wrapper so localSdKeys can be refreshed each session
    const mutableDeps: PeerSyncDependencies = {
      ...deps,
      localSdKeys: [],
    };

    this.protocol = new PeerSyncProtocol(mutableDeps);

    while (this.isSyncing) {
      // Refresh SD keys before each session
      mutableDeps.localSdKeys = await this.fetchLocalSdKeys();

      const session = new MCPeerSyncSession(this.deps.hostname);
      this.syncLoopSession = session;
      try {
        await session.start();
        this.syncLoopSession = null;
        if (!this.protocol) {
          session.close();
          break;
        }
        const peerName = session.connectedPeerName ?? 'Unknown';
        mutableDeps.onProgress = (progress) => {
          console.log('[MPC] protocol onProgress:', progress.type);
          switch (progress.type) {
            case 'handshaking':
              this.broadcastNearbyState({ status: 'handshaking', peerName });
              break;
            case 'exchangingLogs':
              this.broadcastNearbyState({ status: 'exchangingLogs', peerName });
              break;
            case 'syncing':
              this.broadcastNearbyState({
                status: 'syncing',
                peerName,
                candidateCount: progress.candidateCount,
                current: progress.current,
              });
              break;
          }
        };
        mutableDeps.onSessionComplete = (record) => {
          console.log(
            '[MPC] protocol onSessionComplete: itemsExchanged=',
            record.itemsExchanged,
            'errors=',
            record.errors
          );
          this.broadcastNearbyState({
            status: 'done',
            peerName,
            itemsExchanged: record.itemsExchanged,
          });
        };
        await this.protocol.run(session);
      } catch (err) {
        console.error('[MPC] Session error:', err);
        this.broadcastNearbyState({
          status: 'failed',
          error: err instanceof Error ? err.message : String(err),
        });
        if (!session.closed) session.close();
        this.syncLoopSession = null;
      }
    }

    this.broadcastNearbyState({ status: 'idle' });
    this.setSyncStatus(false);
  }

  private buildStaticPeerSyncDeps(): Omit<PeerSyncDependencies, 'localSdKeys'> {
    const { adapter, crdtManager, instanceId, hostname, appVersion } = this.deps;

    return {
      instanceId,
      hostname,
      appVersion,

      trustedPeers: {
        findByInstanceId: (id: string): Promise<TrustedPeer | null> =>
          this.trustedPeers.findByInstanceId(id),
        add: (peer: TrustedPeer): Promise<void> => this.trustedPeers.add(peer),
      },

      peerPendingUpdates: {
        insert: async (update: ReceivedUpdate): Promise<void> => {
          await this.peerPendingUpdates.insert({
            id: generateBase32Id(),
            itemId: update.itemId,
            itemType: update.itemType as 'note' | 'task' | 'folder' | 'project',
            senderInstanceId: update.senderInstanceId,
            senderSequence: update.senderSequence,
            updateData: update.updateData,
            receivedAt: Date.now(),
          });
          await crdtManager.applyPeerUpdateIfLoaded(update.itemId, update.updateData);
        },
      },

      getRecentItems: async (sdKeys: string[], sinceMs: number): Promise<ActivityItem[]> => {
        if (sdKeys.length === 0) return [];
        const placeholders = sdKeys.map(() => '?').join(', ');
        const rows = await adapter.all<{
          id: string;
          sd_id: string;
          modified: number;
          is_task: number;
        }>(
          `SELECT n.id, n.sd_id, n.modified,
                  CASE WHEN t.note_id IS NOT NULL THEN 1 ELSE 0 END AS is_task
           FROM notes n
           LEFT JOIN tasks t ON t.note_id = n.id
           WHERE n.sd_id IN (${placeholders})
             AND n.deleted = 0
             AND n.modified >= ?
           ORDER BY n.modified DESC`,
          [...sdKeys, sinceMs]
        );
        return rows.map((r) => ({
          itemType: (r.is_task ? 'task' : 'note') as ActivityItem['itemType'],
          itemId: r.id,
          lastModified: r.modified,
          sdKey: r.sd_id,
        }));
      },

      getStateVector: async (
        itemType: ActivityItem['itemType'],
        itemId: string
      ): Promise<Uint8Array | null> => {
        if (itemType !== 'note' && itemType !== 'task') return null;
        try {
          const doc = await crdtManager.loadNote(itemId);
          const sv = Y.encodeStateVector(doc);
          await crdtManager.unloadNote(itemId);
          return sv;
        } catch {
          return null;
        }
      },

      computeMissingUpdates: async (
        itemType: ActivityItem['itemType'],
        itemId: string,
        remoteStateVector: Uint8Array
      ): Promise<MissingUpdate[]> => {
        if (itemType !== 'note' && itemType !== 'task') return [];
        try {
          const doc = await crdtManager.loadNote(itemId);
          const update = Y.encodeStateAsUpdate(doc, remoteStateVector);
          // Use the current CRDT log sequence so cleanup only fires once iCloud has
          // delivered all records this synthesized update encompasses (not on the
          // first record, which would prematurely evict the row).
          const vc = crdtManager.getVectorClock(itemId);
          const senderSequence = vc?.[instanceId]?.sequence ?? 0;
          await crdtManager.unloadNote(itemId);
          if (update.length <= 2) return [];
          return [
            {
              senderInstanceId: instanceId,
              senderSequence,
              updateData: update,
            },
          ];
        } catch {
          return [];
        }
      },

      applyUpdate: async (update: ReceivedUpdate): Promise<void> => {
        await this.peerPendingUpdates.insert({
          id: generateBase32Id(),
          itemId: update.itemId,
          itemType: update.itemType as 'note' | 'task' | 'folder' | 'project',
          senderInstanceId: update.senderInstanceId,
          senderSequence: update.senderSequence,
          updateData: update.updateData,
          receivedAt: Date.now(),
        });
        await crdtManager.applyPeerUpdateIfLoaded(update.itemId, update.updateData);
      },

      getCatalogRecords: (sdKeys: string[]): Promise<CatalogRecord[]> =>
        getCatalogRecords(adapter, sdKeys),

      upsertRecord: (record: CatalogRecord): Promise<void> => upsertRecord(adapter, record),

      requestApproval: (peer: PeerInfo): Promise<boolean> => {
        return new Promise<boolean>((resolve) => {
          const resolveOnce = (approved: boolean): void => {
            clearTimeout(timeoutId);
            this.pendingApprovals.delete(peer.instanceId);
            resolve(approved);
          };

          const timeoutId = setTimeout(() => resolveOnce(false), APPROVAL_TIMEOUT_MS);
          this.pendingApprovals.set(peer.instanceId, resolveOnce);

          for (const win of BrowserWindow.getAllWindows()) {
            if (!win.isDestroyed()) {
              win.webContents.send(
                'mpc:requestApproval',
                peer.instanceId,
                peer.hostname,
                peer.sharedSdKeys
              );
            }
          }
        });
      },
    };
  }
}
