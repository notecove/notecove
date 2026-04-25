import 'katex/dist/katex.min.css';
import { Extension, InputRule } from '@tiptap/core';
import {
  InlineMath as BaseInlineMath,
  BlockMath as BaseBlockMath,
} from '@tiptap/extension-mathematics';
import { TextSelection } from '@tiptap/pm/state';
import type { KatexOptions } from 'katex';

// The $ end-anchor is critical: TipTap computes range.from = cursor - match.length,
// so if the regex matches anywhere in the text (not ending at the cursor), the
// replaceWith fires at the wrong position and eats unrelated surrounding text.
// (?<!\$) prevents matching the inner $..$ of $$..$$, avoiding a stray leading $.

const FixedInlineMath = BaseInlineMath.extend({
  addInputRules() {
    return [
      new InputRule({
        find: /(?<!\$)\$([^$\n]+?)\$(?!\$)$/,
        handler: ({ state, range, match }) => {
          const latex = match[1]?.trim();
          if (!latex) return;
          state.tr.replaceWith(range.from, range.to, this.type.create({ latex }));
        },
      }),
    ];
  },

  addKeyboardShortcuts() {
    return {
      // Backspace immediately after an inline math atom: restore $latex$ text with
      // cursor placed before the closing $ so the rule won't immediately re-fire.
      Backspace: () => {
        const { state, view } = this.editor;
        const { selection } = state;
        if (!selection.empty) return false;
        const { $from } = selection;
        const nodeBefore = $from.nodeBefore;
        if (!nodeBefore || nodeBefore.type.name !== 'inlineMath') return false;
        const latex = nodeBefore.attrs['latex'] as string;
        if (!latex) return false;
        const nodeStart = $from.pos - nodeBefore.nodeSize;
        const restoredText = `$${latex}$`;
        const tr = state.tr.replaceWith(nodeStart, $from.pos, state.schema.text(restoredText));
        // Cursor before the closing $ keeps text-before-cursor as "$latex"
        // (no complete $..$ pattern), preventing the input rule from re-firing.
        tr.setSelection(TextSelection.create(tr.doc, nodeStart + restoredText.length - 1));
        view.dispatch(tr);
        return true;
      },
    };
  },
});

// Block math: remove ^ start-anchor so $$ works anywhere on a line, not just
// when the paragraph contains only $$..$$. Use tr.replaceWith directly (not
// insertContentAt, which shifts `from` outside the paragraph when parentOffset
// === 0). ProseMirror schema-fitting lifts the block node out of the paragraph
// automatically. After the replacement the mapped cursor can land on the block
// math node itself (NodeSelection), so we must explicitly set a TextSelection
// to the nearest valid position after the node — otherwise the next keystroke
// replaces the entire block math with the typed character.

const FixedBlockMath = BaseBlockMath.extend({
  addInputRules() {
    return [
      new InputRule({
        find: /\$\$([^\n$]+)\$\$(?!\$)$/,
        handler: ({ state, range, match }) => {
          const latex = match[1]?.trim();
          if (!latex) return;
          const node = this.type.create({ latex });
          state.tr.replaceWith(range.from, range.to, node);
          const mappedEnd = state.tr.mapping.map(range.to);
          const safePos = Math.min(mappedEnd, state.tr.doc.content.size);
          state.tr.setSelection(TextSelection.near(state.tr.doc.resolve(safePos), 1));
        },
      }),
    ];
  },

  addKeyboardShortcuts() {
    return {
      // Backspace at start of paragraph immediately after a blockMath atom:
      // restore $$latex$$ text instead of deleting the whole node.
      Backspace: () => {
        const { state, view } = this.editor;
        const { selection } = state;
        if (!selection.empty) return false;
        const { $from } = selection;
        if ($from.parentOffset !== 0) return false;
        const posBefore = $from.before($from.depth);
        if (posBefore <= 0) return false;
        const nodeBefore = state.doc.resolve(posBefore).nodeBefore;
        if (!nodeBefore || nodeBefore.type.name !== 'blockMath') return false;
        const latex = nodeBefore.attrs['latex'] as string;
        if (!latex) return false;
        const nodeStart = posBefore - nodeBefore.nodeSize;
        const para = state.schema.nodes['paragraph']!.create(
          null,
          state.schema.text(`$$${latex}$$`)
        );
        const tr = state.tr.replaceWith(nodeStart, posBefore, para);
        view.dispatch(tr);
        return true;
      },
    };
  },
});

interface MathematicsOptions {
  katexOptions?: KatexOptions;
}

export const Mathematics = Extension.create<MathematicsOptions>({
  name: 'Mathematics',

  addOptions() {
    return {} as MathematicsOptions;
  },

  addExtensions() {
    const { katexOptions } = this.options;
    const base = katexOptions ?? {};
    return [
      // Block math always uses display mode so \sum/\prod render with limits above/below
      FixedBlockMath.configure({ katexOptions: { ...base, displayMode: true } }),
      FixedInlineMath.configure(katexOptions ? { katexOptions: base } : {}),
    ];
  },
});
