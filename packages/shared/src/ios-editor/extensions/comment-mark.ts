/**
 * iOS Comment Mark Extension
 *
 * A mark extension for highlighting text that has comments attached.
 * Each mark stores the thread ID and can be clicked to select that thread
 * in the comment panel.
 */

import { Mark, mergeAttributes } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { postToSwift } from '../swift-bridge.js';

// Extend TipTap's Commands interface
declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    commentMark: {
      setCommentMark: (threadId: string) => ReturnType;
      toggleCommentMark: (threadId: string) => ReturnType;
      unsetCommentMark: () => ReturnType;
      removeCommentMarkById: (threadId: string) => ReturnType;
    };
  }
}

/**
 * CommentMark TipTap Extension for iOS
 */
export const iOSCommentMark = Mark.create({
  name: 'commentMark',

  // Allow multiple comment marks to stack on the same text range
  excludes: '',

  addAttributes() {
    return {
      threadId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-thread-id'),
        renderHTML: (attributes) => {
          if (!attributes['threadId']) {
            return {};
          }
          return {
            'data-thread-id': attributes['threadId'] as string,
          };
        },
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'span[data-comment-mark]',
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        'data-comment-mark': '',
        class: 'comment-highlight',
      }),
      0,
    ];
  },

  addCommands() {
    return {
      setCommentMark:
        (threadId: string) =>
        ({
          tr,
          state,
          dispatch,
        }: {
          tr: Transaction;
          state: EditorState;
          dispatch?: (tr: Transaction) => void;
        }) => {
          const { from, to } = state.selection;
          const markType = state.schema.marks[this.name];
          if (!markType) return false;

          const mark = markType.create({ threadId });
          if (dispatch) {
            tr.addMark(from, to, mark);
            dispatch(tr);
          }
          return true;
        },
      toggleCommentMark:
        (threadId: string) =>
        ({ commands }: { commands: { toggleMark: (name: string, attrs?: object) => boolean } }) => {
          return commands.toggleMark(this.name, { threadId });
        },
      unsetCommentMark:
        () =>
        ({ commands }: { commands: { unsetMark: (name: string) => boolean } }) => {
          return commands.unsetMark(this.name);
        },
      removeCommentMarkById:
        (threadId: string) =>
        ({
          tr,
          state,
          dispatch,
        }: {
          tr: Transaction;
          state: EditorState;
          dispatch?: (tr: Transaction) => void;
        }) => {
          const { doc } = state;
          let modified = false;

          doc.descendants((node: ProseMirrorNode, pos: number) => {
            if (node.isText) {
              const marks = node.marks.filter(
                (mark) => mark.type.name === this.name && mark.attrs['threadId'] === threadId
              );
              if (marks.length > 0) {
                marks.forEach((mark) => {
                  tr.removeMark(pos, pos + node.nodeSize, mark);
                  modified = true;
                });
              }
            }
          });

          if (modified && dispatch) {
            dispatch(tr);
          }

          return modified;
        },
    };
  },

  // Add click handler to notify Swift when comment is clicked
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('commentMarkClick'),
        props: {
          handleClick(_view, _pos, event) {
            const target = event.target as HTMLElement;
            const commentHighlight = target.closest('.comment-highlight');
            if (commentHighlight) {
              const threadId = commentHighlight.getAttribute('data-thread-id');
              if (threadId) {
                postToSwift('commentClicked', { threadId });
                return true;
              }
            }
            return false;
          },
        },
      }),
    ];
  },
});
