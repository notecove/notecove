/**
 * Trimmed extension list for the read-only embedded body editor shown inside an unfurled
 * task-link card (GH #57, Step 6).
 *
 * Starts from the same node/mark coverage as getEditorExtensions.ts, since Collaboration
 * binds directly to the Y.Doc's XML fragment and any node/mark type present in the stored
 * content needs a matching schema entry here. Drops extensions that only matter for editing
 * (undo history, autoreplace-on-type, search UI, block move/cut, Tab handling, keyboard
 * shortcut remaps, clipboard serialization) since this view is never typed into.
 *
 * Nested task links render as plain chips only - allowUnfurl: false below disables the
 * TaskLinkExtension's own unfurl commands and autocomplete plugin, so an embedded body can
 * never unfurl (and therefore never recurse) another card inside itself.
 */

import StarterKit from '@tiptap/starter-kit';
import { BulletList, OrderedList } from '@tiptap/extension-list';
import Collaboration from '@tiptap/extension-collaboration';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Editor extensions require Yjs types
import * as Y from 'yjs';
import { Hashtag } from './extensions/Hashtag';
import { AtMention } from './extensions/AtMention';
import { Emoji } from './extensions/Emoji';
import { MentionNode } from './extensions/MentionNode';
import { DateChip } from './extensions/DateChip';
import { InterNoteLink } from './extensions/InterNoteLink';
import { TaskLinkExtension } from './extensions/TaskLink';
import { FolderLinkExtension } from './extensions/FolderLink';
import { TriStateTaskItem } from './extensions/TriStateTaskItem';
import { WebLink } from './extensions/WebLink';
import { CommentMark } from './extensions/CommentMark';
import { NotecoveImage } from './extensions/Image';
import { NotecovePDF } from './extensions/PDF';
import { NotecoveVideo } from './extensions/Video';
import { NotecoveFile } from './extensions/NotecoveFile';
import { OEmbedUnfurl } from './extensions/OEmbedUnfurl';
import {
  NotecoveTable,
  NotecoveTableRow,
  NotecoveTableHeader,
  NotecoveTableCell,
} from './extensions/Table';
import { NotecoveListItem } from './extensions/NotecoveListItem';
import { NotecoveCodeBlock } from './extensions/CodeBlockLowlight';
import { CollapsibleHeading } from './extensions/CollapsibleHeading';
import { CollapseDecorations } from './extensions/CollapseDecorations';
import { Mathematics } from './extensions/Mathematics';

/**
 * Creates the extensions array for the read-only task-body editor embedded in an unfurl card.
 *
 * @param yDoc - The Yjs document backing the task's body (guid is the task id)
 * @param taskId - The task id, used to scope attachment lookups and inter-note links
 * @returns Array of configured TipTap extensions
 */
export function getTaskUnfurlBodyExtensions(yDoc: Y.Doc, taskId: string) {
  return [
    StarterKit.configure({
      undoRedo: false,
      bulletList: false,
      orderedList: false,
      listItem: false,
      codeBlock: false,
      link: false,
      heading: false,
    }),
    CollapsibleHeading,
    CollapseDecorations,
    NotecoveCodeBlock,
    BulletList.extend({
      content: '(listItem | taskItem)+',
    }),
    OrderedList.extend({
      content: '(listItem | taskItem)+',
    }),
    NotecoveListItem,
    TriStateTaskItem.configure({
      nested: true,
    }),
    Hashtag,
    AtMention,
    Emoji,
    MentionNode,
    DateChip,
    InterNoteLink.configure({
      getCurrentNoteId: () => taskId,
    }),
    TaskLinkExtension.configure({
      allowUnfurl: false,
    }),
    FolderLinkExtension,
    WebLink,
    CommentMark,
    NotecoveImage.configure({
      getNoteId: () => taskId,
    }),
    NotecovePDF.configure({
      getItemType: () => 'task',
      getItemId: () => taskId,
    }),
    NotecoveVideo.configure({
      getItemType: () => 'task',
      getItemId: () => taskId,
    }),
    NotecoveFile.configure({
      getItemType: () => 'task',
      getItemId: () => taskId,
    }),
    OEmbedUnfurl,
    NotecoveTable,
    NotecoveTableRow,
    NotecoveTableHeader,
    NotecoveTableCell,
    Mathematics.configure({ katexOptions: { throwOnError: false } }),
    Collaboration.configure({
      document: yDoc,
      fragment: yDoc.getXmlFragment('content'),
    }),
  ];
}
