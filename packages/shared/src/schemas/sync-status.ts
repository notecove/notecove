/**
 * `sync status` --json schema (nearby/MPC sync diagnostics) — gh#123 Phase 12.
 *
 * The GET /cli/sync/status handler maps every field explicitly; confirmed
 * an exact match against the CLI's declared ApiClient.getSyncStatus() type,
 * no leak/undersell.
 */
import { z } from 'zod';

export const SyncTrustedPeerSchema = z.strictObject({
  instanceId: z.string(),
  deviceName: z.string(),
  approvedAt: z.number(),
  sharedSdKeys: z.array(z.string()),
});

export const SyncPendingUpdateItemSchema = z.strictObject({
  itemId: z.string(),
  itemType: z.string(),
  count: z.number(),
  latestReceivedAt: z.number(),
  senderInstanceIds: z.array(z.string()),
});

export const SyncStatusSchema = z.strictObject({
  trustedPeers: z.array(SyncTrustedPeerSchema),
  pendingUpdates: z.strictObject({
    total: z.number(),
    byItem: z.array(SyncPendingUpdateItemSchema),
  }),
});

export type SyncStatus = z.infer<typeof SyncStatusSchema>;
