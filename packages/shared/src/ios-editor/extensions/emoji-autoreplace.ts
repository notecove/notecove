/**
 * iOS Emoji Autoreplace Extension
 *
 * Auto-replaces typed emoticons with emoji shortcodes when followed by a space.
 * Mirrors the desktop EmojiAutoreplace extension for consistent behaviour across
 * platforms.
 *
 * Examples:
 *   :) <space>  →  :slightly_smiling_face: <space>
 *   :D <space>  →  :grinning: <space>
 *   <3 <space>  →  :heart: <space>
 *
 * The replacement produces :shortcode: text; the iOS emoji rendering system
 * (iOSEmoji extension) renders it visually.
 *
 * Implementation: uses handleTextInput to intercept the space keystroke,
 * then dispatches TWO separate transactions:
 *   T1 — insert the space (part of the normal typing undo group)
 *   T2 — replace the emoticon+space with :shortcode: space (new undo group)
 *
 * Two dispatches are required because the app uses Y.js collaboration for
 * undo/redo. Y.js's ySyncPlugin sends one change per view update (per
 * dispatch). With appendTransaction, T1 and T2 would be batched into a
 * single view update → single Y.js change → single undo item, making it
 * impossible to undo just the emoji conversion.
 *
 * Between the two dispatches:
 *   - Y.js: undoManager.stopCapturing() forces a new undo group
 *   - prosemirror-history: closeHistory(tr) forces a new undo group
 *   (only one is active at runtime; the other is a harmless no-op)
 *
 * Note: iOS native keyboard autocorrect may convert some emoticons (e.g. :) → 🙂)
 * before TipTap sees them. This is an acceptable platform limitation.
 */

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';
import { yUndoPluginKey } from '@tiptap/y-tiptap';
import { EMOTICON_RULES } from '../../emojis/emoticon-map.js';

const iosEmojiAutoreplaceKey = new PluginKey<null>('iosEmojiAutoreplace');

export const iOSEmojiAutoreplace = Extension.create({
  name: 'iosEmojiAutoreplace',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: iosEmojiAutoreplaceKey,
        props: {
          handleTextInput(view, from, _to, text) {
            if (text !== ' ') return false;

            // Get all text in the current block up to the cursor, plus the space
            const $cursor = view.state.doc.resolve(from);
            const blockStart = $cursor.start();
            const textBefore = view.state.doc.textBetween(blockStart, from) + ' ';

            for (const { pattern, shortcode } of EMOTICON_RULES) {
              const match = pattern.exec(textBefore);
              if (match) {
                // T1: Insert the space (joins the current typing undo group)
                view.dispatch(view.state.tr.insertText(' ', from, from));

                // Force a new undo group before T2.
                // Y.js collaboration undo (real app):
                const yUndoState = yUndoPluginKey.getState(view.state);
                if (yUndoState?.undoManager) {
                  yUndoState.undoManager.stopCapturing();
                }

                // T2: Replace the emoticon+space with :shortcode: space.
                // closeHistory ensures a new prosemirror-history group (tests).
                const newState = view.state;
                const cursorAfterSpace = newState.selection.from;
                const replaceFrom = cursorAfterSpace - match[0].length;
                const replaceTo = cursorAfterSpace;

                view.dispatch(
                  closeHistory(
                    newState.tr
                      .insertText(`:${shortcode}: `, replaceFrom, replaceTo)
                      .setMeta('iosEmojiAutoreplace', true)
                  )
                );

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
