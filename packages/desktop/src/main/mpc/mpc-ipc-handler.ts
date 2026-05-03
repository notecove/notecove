import { ipcMain, BrowserWindow } from 'electron';
import * as Y from 'yjs';
import type { CRDTManager } from '../crdt/types';
import type { DatabaseAdapter } from '@notecove/shared';
import {
  PeerSyncProtocol,
  type PeerSyncDependencies,
  type ActivityItem,
  type TrustedPeer,
  type MissingUpdate,
  type ReceivedUpdate,
  type PeerInfo,
  generateBase32Id,
} from '@notecove/shared';
import { MCPeerSyncSession } from './mc-peer-sync-session';
import { TrustedPeersRepository } from '../database/trusted-peers-repository';
import { PeerPendingUpdatesRepository } from '../database/peer-pending-updates-repository';

export interface MpcHandlerDeps {
  adapter: DatabaseAdapter;
  crdtManager: CRDTManager;
  instanceId: string;
  hostname: string;
  appVersion: string;
  broadcastToAll(channel: string, ...args: unknown[]): void;
}

export class MpcIpcHandler {
  private readonly trustedPeers: TrustedPeersRepository;
  private readonly peerPendingUpdates: PeerPendingUpdatesRepository;
  private protocol: PeerSyncProtocol | null = null;
  private isSyncing = false;

  private readonly pendingApprovals = new Map<string, (approved: boolean) => void>();

  constructor(private readonly deps: MpcHandlerDeps) {
    this.trustedPeers = new TrustedPeersRepository(deps.adapter);
    this.peerPendingUpdates = new PeerPendingUpdatesRepository(deps.adapter);
  }

  register(): void {
    ipcMain.handle('mpc:isAvailable', () => MCPeerSyncSession.isAvailable());

    ipcMain.handle('mpc:startSync', () => {
      if (!MCPeerSyncSession.isAvailable()) throw new Error('MPC not available on this platform');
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
      this.setSyncStatus(false);
    });

    ipcMain.handle('mpc:getTrustedPeers', () => this.trustedPeers.listAll());

    ipcMain.handle('mpc:removeTrustedPeer', async (_event, instanceId: string) => {
      await this.trustedPeers.remove(instanceId);
    });

    ipcMain.on('mpc:approvalResponse', (_event, peerId: string, approved: boolean) => {
      const resolver = this.pendingApprovals.get(peerId);
      if (resolver) {
        this.pendingApprovals.delete(peerId);
        resolver(approved);
      }
    });
  }

  unregister(): void {
    ipcMain.removeHandler('mpc:isAvailable');
    ipcMain.removeHandler('mpc:startSync');
    ipcMain.removeHandler('mpc:stopSync');
    ipcMain.removeHandler('mpc:getTrustedPeers');
    ipcMain.removeHandler('mpc:removeTrustedPeer');
    ipcMain.removeAllListeners('mpc:approvalResponse');
  }

  private setSyncStatus(isSyncing: boolean): void {
    this.deps.broadcastToAll('mpc:syncStatusChanged', isSyncing);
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
      try {
        await session.start();
        await this.protocol.run(session);
      } catch (err) {
        console.error('[MPC] Session error:', err);
        if (!session.closed) session.close();
      }
    }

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
          await crdtManager.unloadNote(itemId);
          if (update.length <= 2) return [];
          return [
            {
              senderInstanceId: instanceId,
              senderSequence: 0,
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

      requestApproval: (peer: PeerInfo): Promise<boolean> => {
        return new Promise<boolean>((resolve) => {
          const resolveOnce = (approved: boolean): void => {
            clearTimeout(timeoutId);
            this.pendingApprovals.delete(peer.instanceId);
            resolve(approved);
          };

          const timeoutId = setTimeout(() => resolveOnce(false), 30_000);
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
