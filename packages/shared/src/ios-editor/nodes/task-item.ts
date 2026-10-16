/**
 * iOS TriStateTaskItem Node
 *
 * Task list item with three states for iOS.
 * Simplified version of desktop's TriStateTaskItem.
 * Supports: unchecked, checked (green ✓), nope (red ✗)
 */

import { Node, mergeAttributes } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

/**
 * Task item state type
 */
export type TaskItemState = 'unchecked' | 'checked' | 'nope';

/**
 * Get the next state in the cycle
 */
function getNextState(currentState: TaskItemState): TaskItemState {
  if (currentState === 'unchecked') return 'checked';
  if (currentState === 'checked') return 'nope';
  return 'unchecked';
}

// Extend TipTap's Commands interface
declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    taskItem: {
      toggleTaskItem: () => ReturnType;
    };
  }
}

/**
 * TriStateTaskItem TipTap Node Extension
 */
export const TriStateTaskItem = Node.create({
  name: 'taskItem',

  addOptions() {
    return {
      nested: true,
      HTMLAttributes: {},
    };
  },

  content() {
    return this.options.nested ? 'paragraph block*' : 'paragraph+';
  },

  defining: true,

  addAttributes() {
    return {
      checked: {
        default: 'unchecked' as TaskItemState,
        keepOnSplit: false,
        parseHTML: (element: HTMLElement) => {
          const dataChecked = element.getAttribute('data-checked');
          if (dataChecked === 'checked' || dataChecked === 'true') return 'checked';
          if (dataChecked === 'nope') return 'nope';
          return 'unchecked';
        },
        renderHTML: (attributes: Record<string, unknown>) => ({
          'data-checked': attributes['checked'],
        }),
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: `li[data-type="${this.name}"]`,
        priority: 51,
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'li',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        'data-type': this.name,
      }),
      [
        'label',
        { class: 'task-checkbox-wrapper', contenteditable: 'false' },
        ['span', { class: 'task-checkbox' }],
      ],
      ['div', { class: 'task-content' }, 0],
    ];
  },

  addKeyboardShortcuts() {
    return {
      Enter: () => this.editor.commands.splitListItem(this.name),
      'Shift-Tab': () => this.editor.commands.liftListItem(this.name),
      Tab: () => this.editor.commands.sinkListItem(this.name),
    };
  },

  addCommands() {
    return {
      toggleTaskItem:
        () =>
        ({ state, chain, editor: ed }: { state: any; chain: () => any; editor: any }) => {
          const { $from } = state.selection;

          // Check if we're in a taskItem
          let inTaskItem = false;
          let inListItem = false;
          for (let depth = $from.depth; depth > 0; depth--) {
            const node = $from.node(depth);
            if (node.type.name === 'taskItem') {
              inTaskItem = true;
              break;
            }
            if (node.type.name === 'listItem') {
              inListItem = true;
              break;
            }
          }

          if (inTaskItem) {
            // Convert taskItem to listItem
            const listItemType = ed.schema.nodes['listItem'];
            if (!listItemType) return false;

            let taskItemPos = -1;
            for (let depth = $from.depth; depth > 0; depth--) {
              if ($from.node(depth).type.name === 'taskItem') {
                taskItemPos = $from.before(depth);
                break;
              }
            }
            if (taskItemPos === -1) return false;

            return chain()
              .command(({ tr }: { tr: any }) => {
                tr.setNodeMarkup(taskItemPos, listItemType, {});
                return true;
              })
              .run();
          }

          if (inListItem) {
            // Convert listItem to taskItem
            let listItemPos = -1;
            for (let depth = $from.depth; depth > 0; depth--) {
              if ($from.node(depth).type.name === 'listItem') {
                listItemPos = $from.before(depth);
                break;
              }
            }
            if (listItemPos === -1) return false;

            return chain()
              .command(({ tr }: { tr: any }) => {
                tr.setNodeMarkup(listItemPos, this.type, { checked: 'unchecked' });
                return true;
              })
              .run();
          }

          // Not in a list - create bullet list then convert to task item
          return chain()
            .toggleBulletList()
            .command(({ tr, state: newState }: { tr: any; state: any }) => {
              const { $from: newFrom } = newState.selection;
              for (let depth = newFrom.depth; depth > 0; depth--) {
                if (newFrom.node(depth).type.name === 'listItem') {
                  const pos = newFrom.before(depth);
                  tr.setNodeMarkup(pos, this.type, { checked: 'unchecked' });
                  return true;
                }
              }
              return false;
            })
            .run();
        },
    };
  },

  addNodeView() {
    return ({ node, HTMLAttributes, getPos, editor }) => {
      const listItem = document.createElement('li');
      const checkboxWrapper = document.createElement('label');
      const checkbox = document.createElement('span');
      const content = document.createElement('div');

      checkboxWrapper.className = 'task-checkbox-wrapper';
      checkboxWrapper.contentEditable = 'false';
      checkbox.className = 'task-checkbox';
      content.className = 'task-content';

      const updateVisualState = (state: TaskItemState) => {
        listItem.dataset['checked'] = state;
        listItem.dataset['type'] = 'taskItem';

        checkbox.textContent = '';
        checkbox.className = 'task-checkbox';

        if (state === 'checked') {
          checkbox.textContent = '✓';
          checkbox.classList.add('task-checkbox-checked');
        } else if (state === 'nope') {
          checkbox.textContent = '✗';
          checkbox.classList.add('task-checkbox-nope');
        }

        // Screen readers get a real checkbox with state, not a glyph (WCAG 4.1.2). Mirrors desktop.
        checkbox.setAttribute('role', 'checkbox');
        checkbox.setAttribute(
          'aria-checked',
          state === 'checked' ? 'true' : state === 'nope' ? 'mixed' : 'false'
        );
        checkbox.setAttribute(
          'aria-label',
          state === 'checked'
            ? 'Task, done'
            : state === 'nope'
              ? "Task, won't do"
              : 'Task, not done'
        );
      };

      // Click handler for cycling through states
      checkboxWrapper.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();

        if (!editor.isEditable) return;
        if (typeof getPos !== 'function') return;

        const position = getPos();
        if (typeof position !== 'number') return;

        const currentNode = editor.state.doc.nodeAt(position);
        if (!currentNode) return;

        const currentState = currentNode.attrs['checked'] as TaskItemState;
        const nextState = getNextState(currentState);

        editor
          .chain()
          .focus(undefined, { scrollIntoView: false })
          .command(({ tr }) => {
            const pos = getPos();
            if (typeof pos !== 'number') return false;

            tr.setNodeMarkup(pos, undefined, {
              ...currentNode.attrs,
              checked: nextState,
            });

            return true;
          })
          .run();
      });

      // Apply HTML attributes
      Object.entries(this.options.HTMLAttributes).forEach(([key, value]) => {
        listItem.setAttribute(key, String(value));
      });
      Object.entries(HTMLAttributes).forEach(([key, value]) => {
        listItem.setAttribute(key, String(value));
      });

      // Set initial state
      const initialState = node.attrs['checked'] as TaskItemState;
      updateVisualState(initialState);

      checkboxWrapper.appendChild(checkbox);
      listItem.appendChild(checkboxWrapper);
      listItem.appendChild(content);

      return {
        dom: listItem,
        contentDOM: content,
        update: (updatedNode: ProseMirrorNode) => {
          if (updatedNode.type !== this.type) return false;
          const newState = updatedNode.attrs['checked'] as TaskItemState;
          updateVisualState(newState);
          return true;
        },
      };
    };
  },
});
