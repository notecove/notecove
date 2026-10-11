/**
 * Accessibility tests for FolderTreeNode (WCAG 4.1.2).
 *
 * The row is a button; aria-selected is not allowed on role=button, so the selected folder
 * is exposed with aria-current instead.
 */

import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import type { NodeModel } from '@minoru/react-dnd-treeview';

import { FolderTreeNode, type FolderTreeNodeProps } from '../FolderTreeNode';
import { expectNoA11yViolations } from '../../../__tests__/a11y-test-utils';

const noop = () => {};

const folder: NodeModel = {
  id: 'folder-1',
  parent: 0,
  text: 'Work',
  droppable: true,
  data: { isSpecial: false, sdId: 'sd-1' },
};

const renderNode = (selectedFolderId: string | null) =>
  render(
    <DndProvider backend={HTML5Backend}>
      <FolderTreeNode
        {...({
          node: folder,
          depth: 0,
          isDropTarget: false,
          handleRef: React.createRef<HTMLDivElement>(),
          onToggle: noop,
          selectedFolderId,
          expandedFolderIds: [],
          treeData: [folder],
          noteCounts: new Map(),
          isMultiSDMode: false,
          activeSdId: undefined,
          onSelect: noop,
          onContextMenu: noop,
          onSdContextMenu: noop,
          onToggleExpand: noop,
          onNoteDrop: noop,
          onTaskDrop: noop,
        } satisfies FolderTreeNodeProps)}
      />
    </DndProvider>
  );

describe('FolderTreeNode accessibility', () => {
  it('marks the selected folder with aria-current, not aria-selected', () => {
    renderNode('folder-1');
    const row = screen.getByRole('button', { name: 'Work' });
    expect(row).toHaveAttribute('aria-current', 'true');
    expect(row).not.toHaveAttribute('aria-selected');
  });

  it('does not mark an unselected folder', () => {
    renderNode(null);
    const row = screen.getByRole('button', { name: 'Work' });
    expect(row).not.toHaveAttribute('aria-current');
    expect(row).not.toHaveAttribute('aria-selected');
  });

  it.each([null, 'folder-1'])('has no axe violations (selected=%s)', async (selected) => {
    const { container } = renderNode(selected);
    await expectNoA11yViolations(container);
  });
});
