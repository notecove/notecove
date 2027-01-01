/**
 * Chat channel unread tracking and cross-channel thread aggregation (gh#131
 * unread indicators, gh#131 Threads nav item), shared between the CLI REST
 * routes and the desktop IPC handlers (gh#131 code review Finding - Code
 * Smells / Structural: this used to be one of 5 unrelated concerns grouped
 * into a single chat-message-helpers.ts grab-bag file; split out here as its
 * own module).
 */

import type { SqliteDatabase } from '../database';
import type { EmbeddedLink } from '@notecove/shared/chat';
import { toMessageResponse } from './chat-message-response';

/**
 * Which of the given channel ids have at least one message newer than this
 * device's local read-state for that channel (gh#131 unread indicators). A
 * channel with no messages at all is never unread. Desktop-IPC-only concern
 * (drives the sidebar's unread dot) but kept here, alongside the rest of the
 * channel/message response shaping, for the same testability this module's
 * other helpers get.
 */
export async function getUnreadChannelIds(
  database: SqliteDatabase,
  channelIds: string[]
): Promise<Set<string>> {
  const latestByChannel = await database.getChatMessageRepository().getLatestMessageTimestamps();
  // Single query for every channel's read state, not one query per channel
  // in the loop below (gh#131 code review Finding - Performance: N+1).
  const readStateByChannel = await database.getChatChannelReadStateRepository().getAllReadStates();

  const unread = new Set<string>();
  for (const channelId of channelIds) {
    const latestCreated = latestByChannel.get(channelId);
    if (latestCreated === undefined) continue;
    const lastReadCreated = readStateByChannel.get(channelId)?.lastReadCreated ?? 0;
    if (latestCreated > lastReadCreated) {
      unread.add(channelId);
    }
  }
  return unread;
}

export interface ChatThreadSummaryResponse {
  channelId: string;
  channelName: string;
  message: Awaited<ReturnType<typeof toMessageResponse>>;
  unread: boolean;
  latestActivityCreated: number;
}

/**
 * Threads (messages with replies) across every channel in an SD that this
 * profile started or replied to, for the sidebar's "Threads" nav item
 * (gh#131 Threads nav item). Modeled on Slack's "Threads" view: unread
 * threads first, each group newest-activity-first.
 */
export async function getThreadsForProfile(
  database: SqliteDatabase,
  sdId: string,
  profileId: string
): Promise<ChatThreadSummaryResponse[]> {
  const chatChannelRepo = database.getChatChannelRepository();
  const chatMessageRepo = database.getChatMessageRepository();
  const chatReplyRepo = database.getChatMessageReplyRepository();
  const chatReactionRepo = database.getChatMessageReactionRepository();
  const readStateRepo = database.getChatThreadReadStateRepository();
  const channels = await chatChannelRepo.getChannelsForSD(sdId);
  const channelById = new Map(channels.map((c) => [c.id, c]));

  const rootMessages = await chatMessageRepo.getThreadRootMessagesForProfile(sdId, profileId);

  const threads = await Promise.all(
    rootMessages.map(async (m): Promise<ChatThreadSummaryResponse | null> => {
      const channel = channelById.get(m.channelId);
      if (!channel) return null;

      const replies = await chatReplyRepo.getRepliesForMessage(m.id);
      const reactions = await chatReactionRepo.getReactionsForTarget({
        targetType: 'message',
        targetId: m.id,
      });
      const embeddedLinks: EmbeddedLink[] = m.embeddedLinksJson
        ? JSON.parse(m.embeddedLinksJson)
        : [];
      const message = await toMessageResponse(
        { ...m, embeddedLinks },
        database,
        channel.sdId,
        replies,
        reactions
      );

      const latestReply = replies.reduce<(typeof replies)[number] | null>(
        (latest, r) => (latest === null || r.created > latest.created ? r : latest),
        null
      );
      const latestIsReply = latestReply !== null && latestReply.created > m.created;
      const latestActivityCreated = latestIsReply ? latestReply.created : m.created;
      const latestActivityAuthorId = latestIsReply ? latestReply.authorId : m.authorId;
      const { lastReadCreated } = await readStateRepo.getReadState(m.id);
      // Never unread for a reply/root message this profile itself authored
      // (gh#131 bug fix): replying in your own thread must not flip its own
      // unread dot, even though the new reply's timestamp is newer than the
      // read-state we last recorded before the reply was sent.
      const unread =
        latestActivityAuthorId !== profileId && latestActivityCreated > lastReadCreated;

      return {
        channelId: channel.id,
        channelName: channel.name,
        message,
        unread,
        latestActivityCreated,
      };
    })
  );

  return threads
    .filter((t): t is ChatThreadSummaryResponse => t !== null)
    .sort((a, b) => {
      if (a.unread !== b.unread) return a.unread ? -1 : 1;
      return b.latestActivityCreated - a.latestActivityCreated;
    });
}
