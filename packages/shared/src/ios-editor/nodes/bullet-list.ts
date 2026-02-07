/**
 * iOS NotecoveBulletList Node
 *
 * Custom BulletList that accepts both listItem and taskItem.
 * This matches the desktop schema where taskItems live inside bulletList.
 */

import { Node, mergeAttributes } from '@tiptap/core';

// Extend TipTap's Commands interface
declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    bulletList: {
      toggleBulletList: () => ReturnType;
    };
  }
}

/**
 * NotecoveBulletList TipTap Node Extension
 */
export const NotecoveBulletList = Node.create({
  name: 'bulletList',
  group: 'block list',
  content: '(listItem | taskItem)+',

  parseHTML() {
    return [{ tag: 'ul' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['ul', mergeAttributes(HTMLAttributes), 0];
  },

  addCommands() {
    return {
      toggleBulletList:
        () =>
        ({
          commands,
        }: {
          commands: { toggleList: (listType: string, itemType: string) => boolean };
        }) => {
          return commands.toggleList('bulletList', 'listItem');
        },
    };
  },

  addKeyboardShortcuts() {
    return {
      'Mod-Shift-8': () => this.editor.commands.toggleBulletList(),
    };
  },
});
