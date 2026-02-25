/**
 * iOS Editor Extensions
 *
 * Re-exports all TipTap extensions for the iOS editor.
 */

export {
  iOSInterNoteLink,
  setNoteTitle,
  getNoteTitle,
  setHeadingText,
  clearNoteTitleCache,
  setCurrentNoteId,
  getCurrentNoteId,
  findAndDecorateLinks,
  findLinkEndingAt,
  findLinkStartingAt,
} from './inter-note-link.js';

export { iOSHashtag, findHashtags } from './hashtag.js';

export {
  iOSLinkAutocomplete,
  isLinkAutocompleteActive,
  cacheNoteTitle,
  type NoteSuggestionItem,
  type HeadingSuggestionItem,
  type EntireNoteSuggestionItem,
  type TaskSuggestionItem,
  type SuggestionItem,
  type HeadingInfo,
} from './link-autocomplete.js';

export {
  iOSAtMention,
  iOSMentionNode,
  handleDatePickerResult as handleMentionDatePickerResult,
  handleMentionUsersResult,
  hashStringToColor,
  type MentionUserItem,
  type MentionItem,
} from './mention.js';

export {
  iOSDateChip,
  handleDatePickerResult as handleDateChipResult,
  registerDatePickerCallback,
  getNextDatePickerRequestId,
} from './date-chip.js';

export {
  iOSOEmbedUnfurl,
  handleOEmbedResult,
  setOEmbedEditor,
  type OEmbedUnfurlAttrs,
} from './oembed-unfurl.js';

export { iOSCommentMark } from './comment-mark.js';

export { iOSEmoji } from './emoji.js';

export {
  iOSWebLink,
  handleChipMetadataResponse,
  setWebLinkEditor,
  getIOSLinkDisplayPreference,
  setIOSLinkDisplayPreference,
  chipPluginKey,
  type LinkDisplayPreference,
} from './web-link.js';

export {
  iOSTaskLink,
  updateTaskLinkState,
  markTaskLinkBroken,
  clearTaskLinkCache,
  findAndDecorateTaskLinks as findAndDecorateTaskLinksForTasks,
  findTaskLinkEndingAt,
  findTaskLinkStartingAt,
  type TaskLinkData,
} from './task-link.js';
