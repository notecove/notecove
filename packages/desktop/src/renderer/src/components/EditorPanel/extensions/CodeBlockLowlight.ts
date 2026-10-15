/**
 * CodeBlockLowlight Extension
 *
 * TipTap extension for syntax-highlighted code blocks using lowlight.
 * Supports auto-detection when no language is specified.
 *
 * @see plans/syntax-highlighting-triple-quotes/PLAN.md
 */

import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { ReactNodeViewRenderer } from '@tiptap/react';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { all, createLowlight } from 'lowlight';
import { CodeBlockComponent } from '../CodeBlockComponent';
import { getCodeBlockLineRange } from './codeBlockLineRange';

/**
 * Supported languages for syntax highlighting.
 * These are the most commonly used languages and are available in the language selector.
 * Lowlight supports many more languages via auto-detection.
 */
export const SUPPORTED_LANGUAGES = [
  'plaintext',
  'javascript',
  'typescript',
  'python',
  'java',
  'c',
  'cpp',
  'go',
  'rust',
  'ruby',
  'php',
  'html',
  'css',
  'sql',
  'json',
  'yaml',
  'markdown',
  'bash',
  'shell',
  'xml',
  'diff',
] as const;

// Create lowlight instance with all languages for maximum compatibility
// This includes go, rust, yaml, and 190+ other languages
const lowlight = createLowlight(all);

/**
 * NotecoveCodeBlock extension
 *
 * Extends TipTap's CodeBlockLowlight with:
 * - Common language subset for syntax highlighting
 * - Auto-detection when no language specified
 * - Language selector dropdown via React NodeView
 * - Keyboard shortcut: Cmd+Shift+C (Mac) / Ctrl+Shift+C (Win/Linux)
 * - Optional line numbers (per-block toggle)
 */
export const NotecoveCodeBlock = CodeBlockLowlight.extend({
  addAttributes() {
    const parentAttributes = this.parent?.() ?? {};
    return {
      ...parentAttributes,
      showLineNumbers: {
        default: false,
        parseHTML: (element: HTMLElement) =>
          element.getAttribute('data-show-line-numbers') === 'true',
        renderHTML: (attributes: Record<string, unknown>) => {
          if (!attributes['showLineNumbers']) {
            return {};
          }
          return { 'data-show-line-numbers': 'true' };
        },
      },
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockComponent);
  },

  addProseMirrorPlugins() {
    return [
      ...(this.parent?.() ?? []),
      new Plugin({
        key: new PluginKey('codeBlockTripleClick'),
        props: {
          // Triple-click selects one logical line (terminal-style), not the whole block
          handleTripleClick(view, pos) {
            const $pos = view.state.doc.resolve(pos);
            if ($pos.parent.type.name !== 'codeBlock') {
              return false;
            }
            const blockStart = $pos.start();
            const { from, to } = getCodeBlockLineRange($pos.parent.textContent, pos - blockStart);
            view.dispatch(
              view.state.tr.setSelection(
                TextSelection.create(view.state.doc, blockStart + from, blockStart + to)
              )
            );
            return true;
          },
        },
      }),
    ];
  },

  addKeyboardShortcuts() {
    return {
      // IMPORTANT: Inherit parent keyboard shortcuts (Enter, ArrowDown, Backspace)
      // These enable exiting the code block at document end
      ...this.parent?.(),
      'Mod-Shift-c': () => {
        return this.editor.commands.toggleCodeBlock();
      },
    };
  },
}).configure({
  lowlight,
  // Default to no language (triggers auto-detect)
  defaultLanguage: null,
});
