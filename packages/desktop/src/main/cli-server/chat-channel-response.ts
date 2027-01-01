/**
 * Chat channel response shaping (gh#131 Phase 1-2): the CLI REST routes and
 * the desktop IPC handlers must return the exact same channel JSON shape, so
 * both surfaces build it through this one function (gh#131 code review
 * Finding - Code Smells / Structural: this used to be one of 5 unrelated
 * concerns grouped into a single chat-message-helpers.ts grab-bag file; split
 * out here as its own module).
 */

import type { ChatChannelCache } from '@notecove/shared';

export interface ChannelResponseInput {
  id: string;
  sdId: string;
  name: string;
  participants: string[];
  pinnedLinkId: string | null;
  description: string | null;
  deleted: boolean;
  created: number;
  modified: number;
}

export function toChannelResponse(input: ChannelResponseInput) {
  return {
    id: input.id,
    sdId: input.sdId,
    name: input.name,
    participants: input.participants,
    pinnedLinkId: input.pinnedLinkId,
    description: input.description,
    deleted: input.deleted,
    created: input.created,
    modified: input.modified,
  };
}

export function channelCacheToResponse(cache: ChatChannelCache) {
  return toChannelResponse({
    id: cache.id,
    sdId: cache.sdId,
    name: cache.name,
    participants: JSON.parse(cache.participantsJson) as string[],
    pinnedLinkId: cache.pinnedLinkId,
    description: cache.description,
    deleted: cache.deleted,
    created: cache.created,
    modified: cache.modified,
  });
}
