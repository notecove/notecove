import { Extension, InputRule } from '@tiptap/core';
import {
  InlineMath as BaseInlineMath,
  BlockMath as BaseBlockMath,
} from '@tiptap/extension-mathematics';
import { TextSelection } from '@tiptap/pm/state';
import type { KatexOptions } from 'katex';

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
        tr.setSelection(TextSelection.create(tr.doc, nodeStart + restoredText.length - 1));
        view.dispatch(tr);
        return true;
      },
    };
  },
});

// Block math: use tr.replaceWith (not insertContentAt, which shifts `from`
// outside the paragraph when parentOffset === 0). After schema-fitting lifts
// the block node out of the paragraph, the mapped cursor can land on the node
// itself (NodeSelection); an explicit TextSelection.near() call prevents the
// next keystroke from replacing the entire block math with the typed character.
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
      FixedBlockMath.configure({ katexOptions: { ...base, displayMode: true } }),
      FixedInlineMath.configure(katexOptions ? { katexOptions: base } : {}),
    ];
  },
});
