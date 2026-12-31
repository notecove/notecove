/**
 * Chat channel response schema — the CLI --json shape for channel commands.
 *
 * ChannelSchema deliberately excludes `purged`, mirroring
 * ProjectResponseSchema's exclusion of the same field (project-response.ts):
 * it's purge-vs-restore bookkeeping, never meant for the CLI API.
 */
import { z } from 'zod';

export const ChannelSchema = z.strictObject({
  id: z.string(),
  sdId: z.string(),
  name: z.string(),
  participants: z.array(z.string()),
  pinnedLinkId: z.string().nullable(),
  description: z.string().nullable(),
  deleted: z.boolean(),
  created: z.number(),
  modified: z.number(),
});

export type Channel = z.infer<typeof ChannelSchema>;

export const ChannelListResponseSchema = z.array(ChannelSchema);

export const ChannelCreateResultSchema = z.strictObject({
  success: z.boolean(),
  channelId: z.string(),
  channel: ChannelSchema,
});

export const ChannelMutationResultSchema = z.strictObject({
  success: z.boolean(),
  channel: ChannelSchema,
});

export const ChannelPurgeResultSchema = z.strictObject({
  success: z.boolean(),
});

/**
 * An item (task/note/folder) embedded as a link in a chat message, captured
 * with the sender's vector clock at send time so gating can tell whether
 * the recipient's local copy has caught up (Phase 3: delivery gating).
 */
export const EmbeddedLinkSchema = z.strictObject({
  linkType: z.enum(['task', 'note', 'folder']),
  itemId: z.string(),
  vectorClockAtSend: z.record(z.string(), z.number()),
});

export type EmbeddedLink = z.infer<typeof EmbeddedLinkSchema>;
