/**
 * CRDT document for a single chat channel
 *
 * Per-channel, non-singleton, SD-scoped Y.Doc (not embedded in another
 * entity's doc), following the same load/unload/sync lifecycle as notes
 * and tasks. Messages/replies/reactions are modeled on NoteDoc's comment
 * threads (note-doc.ts), but without anchor fields since chat messages
 * aren't anchored to note text. The channel (not the individual message)
 * is the attachment-owning item, mirroring how comment images are owned
 * by their parent note/task.
 */

import * as Y from 'yjs';
import type { EntityId } from '../types.js';
import { generateCompactId } from '../utils/uuid-encoding.js';
import type { UpdateOrigin } from './update-origin.js';
import type { EmbeddedLink } from '../chat/embedded-links.js';

export interface ChannelMetadata {
  id: EntityId;
  sdId: EntityId;
  name: string;
  participants: string[];
  pinnedLinkId: string | null;
  description: string | null;
  deleted: boolean;
  purged: boolean;
  created: number;
  modified: number;
}

export type CreateChannelInput = Omit<
  ChannelMetadata,
  'pinnedLinkId' | 'description' | 'purged' | 'created' | 'modified'
> & {
  pinnedLinkId?: string | null;
  description?: string | null;
};

export type UpdateChannelInput = Partial<
  Pick<ChannelMetadata, 'name' | 'participants' | 'pinnedLinkId' | 'description'>
>;

/**
 * Author identity fields that travel together on every message/reply/
 * reaction (gh#131 code review Finding - Code Smells / Data, High: these
 * three fields were previously hand-duplicated across ChannelMessage,
 * ChannelReply and ChannelReaction instead of sharing one value object).
 * Reactions only carry the authorId/authorName subset - authorHandle isn't
 * needed for a reaction's display.
 */
export interface ChatAuthor {
  authorId: string;
  authorName: string;
  authorHandle: string;
}

export interface ChannelMessage extends ChatAuthor {
  id: EntityId;
  channelId: EntityId;
  content: string;
  contentJson?: string;
  created: number;
  modified: number;
  editedAt?: number;
  deleted: boolean;
  deletedAt?: number;
  /**
   * Items linked from this message's content ([[T:..]]/[[F:..]]/bare
   * [[..]]/[[N:..]]), each stamped with that item's vector clock as of
   * send time, for delivery gating (gh#131 Phase 3).
   */
  embeddedLinks: EmbeddedLink[];
}

export type CreateChannelMessageInput = Omit<
  ChannelMessage,
  'id' | 'deleted' | 'deletedAt' | 'editedAt' | 'embeddedLinks'
> & {
  embeddedLinks?: EmbeddedLink[];
};

export interface EditMessageInput {
  content?: string;
  contentJson?: string;
}

export interface ChannelReply extends ChatAuthor {
  id: EntityId;
  messageId: EntityId;
  content: string;
  contentJson?: string;
  created: number;
  modified: number;
}

export type CreateChannelReplyInput = Omit<ChannelReply, 'id'>;

/**
 * What a reaction is attached to (gh#131 code review Finding - Code Smells /
 * Data, Medium: targetType/targetId were previously passed around loosely as
 * a pair instead of a discriminated type).
 */
export interface ReactionTarget {
  targetType: 'message' | 'reply';
  targetId: EntityId;
}

export interface ChannelReaction
  extends Pick<ChatAuthor, 'authorId' | 'authorName'>, ReactionTarget {
  id: EntityId;
  emoji: string;
  created: number;
}

export type CreateChannelReactionInput = Omit<ChannelReaction, 'id'>;

/**
 * Generate a compact EntityId for a new channel/message/reply/reaction.
 */
function generateChatId(): EntityId {
  return generateCompactId();
}

/**
 * CRDT document for a single chat channel.
 * Wraps a Y.Doc with a 'metadata' Y.Map and a 'messages' Y.Map<messageId, Y.Map>.
 */
export class ChannelDoc {
  readonly doc: Y.Doc;
  private readonly metadata: Y.Map<unknown>;

  constructor(channelId: EntityId, existingDoc?: Y.Doc) {
    this.doc = existingDoc ?? new Y.Doc({ guid: channelId });
    this.metadata = this.doc.getMap('metadata');
  }

  static fromUpdate(channelId: EntityId, update: Uint8Array): ChannelDoc {
    const doc = new ChannelDoc(channelId);
    doc.applyUpdate(update);
    return doc;
  }

  /**
   * Get the messages Y.Map (lazily initialized).
   * Structure: Map<messageId, Y.Map with message fields + replies + reactions>
   */
  private get messages(): Y.Map<Y.Map<unknown>> {
    return this.doc.getMap('messages');
  }

  isInitialized(): boolean {
    return this.metadata.has('id');
  }

  hasMetadata(): boolean {
    return (
      this.metadata.has('id') &&
      this.metadata.has('sdId') &&
      this.metadata.has('created') &&
      this.metadata.has('modified')
    );
  }

  initialize(input: CreateChannelInput): void {
    const now = Date.now();
    this.doc.transact(() => {
      this.metadata.set('id', input.id);
      this.metadata.set('sdId', input.sdId);
      this.metadata.set('name', input.name);
      this.metadata.set('participants', JSON.stringify(input.participants));
      this.metadata.set('pinnedLinkId', input.pinnedLinkId ?? null);
      this.metadata.set('description', input.description ?? null);
      this.metadata.set('deleted', false);
      this.metadata.set('purged', false);
      this.metadata.set('created', now);
      this.metadata.set('modified', now);
    }, 'user');
  }

  updateMetadata(fields: UpdateChannelInput): void {
    this.doc.transact(() => {
      if (fields.name !== undefined) this.metadata.set('name', fields.name);
      if (fields.participants !== undefined)
        this.metadata.set('participants', JSON.stringify(fields.participants));
      if (fields.pinnedLinkId !== undefined) this.metadata.set('pinnedLinkId', fields.pinnedLinkId);
      if (fields.description !== undefined) this.metadata.set('description', fields.description);
      this.metadata.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Soft-delete the channel (Recently-Deleted-equivalent).
   */
  deleteChannel(): void {
    this.doc.transact(() => {
      this.metadata.set('deleted', true);
      this.metadata.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Restore a soft-deleted channel. Throws if the channel has been purged.
   */
  restoreChannel(): void {
    if (this.metadata.get('purged') === true) {
      throw new Error('Cannot restore a purged channel');
    }

    this.doc.transact(() => {
      this.metadata.set('deleted', false);
      this.metadata.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Permanently delete the channel (irreversible). Mirrors
   * projects-doc.ts's purgeProject: sets both purged and deleted.
   */
  purgeChannel(): void {
    this.doc.transact(() => {
      this.metadata.set('purged', true);
      this.metadata.set('deleted', true);
      this.metadata.set('modified', Date.now());
    }, 'user');
  }

  getMetadata(): ChannelMetadata | null {
    if (!this.isInitialized()) {
      return null;
    }

    const participantsRaw = this.metadata.get('participants') as string | undefined;

    return {
      id: this.metadata.get('id') as string,
      sdId: this.metadata.get('sdId') as string,
      name: this.metadata.get('name') as string,
      participants: participantsRaw ? (JSON.parse(participantsRaw) as string[]) : [],
      pinnedLinkId: (this.metadata.get('pinnedLinkId') as string | null) ?? null,
      description: (this.metadata.get('description') as string | null) ?? null,
      deleted: (this.metadata.get('deleted') as boolean) ?? false,
      purged: (this.metadata.get('purged') as boolean) ?? false,
      created: this.metadata.get('created') as number,
      modified: this.metadata.get('modified') as number,
    };
  }

  // ============================================================================
  // MESSAGES
  // ============================================================================

  getMessages(): ChannelMessage[] {
    const result: ChannelMessage[] = [];
    this.messages.forEach((messageMap, id) => {
      result.push(this.mapToMessage(id, messageMap));
    });
    return result;
  }

  getMessage(messageId: string): ChannelMessage | null {
    const messageMap = this.messages.get(messageId);
    if (!messageMap) return null;
    return this.mapToMessage(messageId, messageMap);
  }

  addMessage(message: CreateChannelMessageInput): string {
    const id = generateChatId();

    this.doc.transact(() => {
      const messageMap = new Y.Map<unknown>();

      messageMap.set('channelId', message.channelId);
      messageMap.set('authorId', message.authorId);
      messageMap.set('authorName', message.authorName);
      messageMap.set('authorHandle', message.authorHandle);
      messageMap.set('content', message.content);
      if (message.contentJson !== undefined) {
        messageMap.set('contentJson', message.contentJson);
      }
      messageMap.set('created', message.created);
      messageMap.set('modified', message.modified);
      messageMap.set('deleted', false);
      messageMap.set('embeddedLinks', JSON.stringify(message.embeddedLinks ?? []));

      messageMap.set('replies', new Y.Array<Y.Map<unknown>>());
      messageMap.set('reactions', new Y.Array<Y.Map<unknown>>());

      this.messages.set(id, messageMap);
    }, 'user');

    return id;
  }

  /**
   * Edit a message's content. Overwrite-style LWW mutation (Stale-State
   * Guard for Edits is enforced by the caller, not here).
   */
  editMessage(messageId: string, edit: EditMessageInput): void {
    const messageMap = this.messages.get(messageId);
    if (!messageMap) {
      throw new Error(`Message ${messageId} not found`);
    }

    this.doc.transact(() => {
      if (edit.content !== undefined) {
        messageMap.set('content', edit.content);
      }
      if (edit.contentJson !== undefined) {
        messageMap.set('contentJson', edit.contentJson);
      }
      const now = Date.now();
      messageMap.set('editedAt', now);
      messageMap.set('modified', now);
    }, 'user');
  }

  /**
   * Soft-delete a message: sets deleted/deletedAt but keeps the message's
   * slot so thread/ordering integrity is preserved. UI renders a tombstone.
   */
  deleteMessage(messageId: string): void {
    const messageMap = this.messages.get(messageId);
    if (!messageMap) {
      throw new Error(`Message ${messageId} not found`);
    }

    this.doc.transact(() => {
      const now = Date.now();
      messageMap.set('deleted', true);
      messageMap.set('deletedAt', now);
      messageMap.set('modified', now);
    }, 'user');
  }

  // ============================================================================
  // REPLIES
  // ============================================================================

  getReplies(messageId: string): ChannelReply[] {
    const messageMap = this.messages.get(messageId);
    if (!messageMap) return [];

    const repliesArray = messageMap.get('replies') as Y.Array<Y.Map<unknown>> | undefined;
    if (!repliesArray) return [];

    return repliesArray.toArray().map((replyMap) => this.mapToReply(replyMap));
  }

  addReply(messageId: string, reply: CreateChannelReplyInput): string {
    const messageMap = this.messages.get(messageId);
    if (!messageMap) {
      throw new Error(`Message ${messageId} not found`);
    }

    const id = generateChatId();

    this.doc.transact(() => {
      let repliesArray = messageMap.get('replies') as Y.Array<Y.Map<unknown>> | undefined;
      if (!repliesArray) {
        repliesArray = new Y.Array<Y.Map<unknown>>();
        messageMap.set('replies', repliesArray);
      }

      const replyMap = new Y.Map<unknown>();
      replyMap.set('id', id);
      replyMap.set('messageId', reply.messageId);
      replyMap.set('authorId', reply.authorId);
      replyMap.set('authorName', reply.authorName);
      replyMap.set('authorHandle', reply.authorHandle);
      replyMap.set('content', reply.content);
      if (reply.contentJson !== undefined) {
        replyMap.set('contentJson', reply.contentJson);
      }
      replyMap.set('created', reply.created);
      replyMap.set('modified', reply.modified);

      repliesArray.push([replyMap]);
    }, 'user');

    return id;
  }

  // ============================================================================
  // REACTIONS
  // ============================================================================

  getReactions(messageId: string): ChannelReaction[] {
    const messageMap = this.messages.get(messageId);
    if (!messageMap) return [];

    const reactionsArray = messageMap.get('reactions') as Y.Array<Y.Map<unknown>> | undefined;
    if (!reactionsArray) return [];

    return reactionsArray.toArray().map((reactionMap) => this.mapToReaction(reactionMap));
  }

  addReaction(messageId: string, reaction: CreateChannelReactionInput): string {
    const messageMap = this.messages.get(messageId);
    if (!messageMap) {
      throw new Error(`Message ${messageId} not found`);
    }

    const id = generateChatId();

    this.doc.transact(() => {
      let reactionsArray = messageMap.get('reactions') as Y.Array<Y.Map<unknown>> | undefined;
      if (!reactionsArray) {
        reactionsArray = new Y.Array<Y.Map<unknown>>();
        messageMap.set('reactions', reactionsArray);
      }

      const reactionMap = new Y.Map<unknown>();
      reactionMap.set('id', id);
      reactionMap.set('targetType', reaction.targetType);
      reactionMap.set('targetId', reaction.targetId);
      reactionMap.set('emoji', reaction.emoji);
      reactionMap.set('authorId', reaction.authorId);
      reactionMap.set('authorName', reaction.authorName);
      reactionMap.set('created', reaction.created);

      reactionsArray.push([reactionMap]);
    }, 'user');

    return id;
  }

  removeReaction(messageId: string, reactionId: string): void {
    const messageMap = this.messages.get(messageId);
    if (!messageMap) return;

    const reactionsArray = messageMap.get('reactions') as Y.Array<Y.Map<unknown>> | undefined;
    if (!reactionsArray) return;

    this.doc.transact(() => {
      for (let i = 0; i < reactionsArray.length; i++) {
        const reactionMap = reactionsArray.get(i);
        if (reactionMap.get('id') === reactionId) {
          reactionsArray.delete(i, 1);
          break;
        }
      }
    }, 'user');
  }

  // ============================================================================
  // SYNC
  // ============================================================================

  encodeStateAsUpdate(): Uint8Array {
    return Y.encodeStateAsUpdate(this.doc);
  }

  applyUpdate(update: Uint8Array, origin: UpdateOrigin = 'remote'): void {
    Y.applyUpdate(this.doc, update, origin);
  }

  destroy(): void {
    this.doc.destroy();
  }

  // ============================================================================
  // PRIVATE HELPERS
  // ============================================================================

  private mapToMessage(id: string, map: Y.Map<unknown>): ChannelMessage {
    const message: ChannelMessage = {
      id,
      channelId: map.get('channelId') as EntityId,
      authorId: map.get('authorId') as string,
      authorName: map.get('authorName') as string,
      authorHandle: map.get('authorHandle') as string,
      content: map.get('content') as string,
      created: map.get('created') as number,
      modified: map.get('modified') as number,
      deleted: (map.get('deleted') as boolean) ?? false,
      embeddedLinks: this.parseEmbeddedLinks(map.get('embeddedLinks') as string | undefined),
    };
    const contentJson = map.get('contentJson') as string | undefined;
    if (contentJson !== undefined) {
      message.contentJson = contentJson;
    }
    const editedAt = map.get('editedAt') as number | undefined;
    if (editedAt !== undefined) {
      message.editedAt = editedAt;
    }
    const deletedAt = map.get('deletedAt') as number | undefined;
    if (deletedAt !== undefined) {
      message.deletedAt = deletedAt;
    }
    return message;
  }

  private parseEmbeddedLinks(raw: string | undefined): EmbeddedLink[] {
    return raw ? (JSON.parse(raw) as EmbeddedLink[]) : [];
  }

  private mapToReply(map: Y.Map<unknown>): ChannelReply {
    const reply: ChannelReply = {
      id: map.get('id') as EntityId,
      messageId: map.get('messageId') as EntityId,
      authorId: map.get('authorId') as string,
      authorName: map.get('authorName') as string,
      authorHandle: map.get('authorHandle') as string,
      content: map.get('content') as string,
      created: map.get('created') as number,
      modified: map.get('modified') as number,
    };
    const contentJson = map.get('contentJson') as string | undefined;
    if (contentJson !== undefined) {
      reply.contentJson = contentJson;
    }
    return reply;
  }

  private mapToReaction(map: Y.Map<unknown>): ChannelReaction {
    return {
      id: map.get('id') as EntityId,
      targetType: map.get('targetType') as 'message' | 'reply',
      targetId: map.get('targetId') as EntityId,
      emoji: map.get('emoji') as string,
      authorId: map.get('authorId') as string,
      authorName: map.get('authorName') as string,
      created: map.get('created') as number,
    };
  }
}
