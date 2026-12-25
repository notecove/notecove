/**
 * Chat Channels
 *
 * Rich-content helpers for chat channel messages/replies.
 */

export {
  chatMessagePlainText,
  chatMessageMarkdown,
  markdownToChatMessageJson,
  sanitizeChatMessageDoc,
  chatMessageContentJsonFromInput,
  chatMessageImageIds,
  chatMessageHasContent,
  type ChatMessageContentFields,
  type ChatMessageInputFormat,
} from './rich-content.js';
