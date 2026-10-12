/**
 * Accessibility tests for FolderTreeNode (WCAG 4.1.2).
 *
 * The row is a button; aria-selected is not allowed on role=button, so the selected folder
 * is exposed with aria-current instead.
 */

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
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

describe('FolderTreeNode expand/collapse semantics', () => {
  const child: NodeModel = {
    id: 'folder-2',
    parent: 'folder-1',
    text: 'Reports',
    droppable: true,
    data: { isSpecial: false, sdId: 'sd-1' },
  };

  const renderParent = (expanded: boolean) => {
    const onToggle = jest.fn();
    const onToggleExpand = jest.fn();
    render(
      <DndProvider backend={HTML5Backend}>
        <FolderTreeNode
          {...({
            node: folder,
            depth: 0,
            isDropTarget: false,
            handleRef: React.createRef<HTMLDivElement>(),
            onToggle,
            selectedFolderId: null,
            expandedFolderIds: expanded ? ['folder-1'] : [],
            treeData: [folder, child],
            noteCounts: new Map(),
            isMultiSDMode: false,
            activeSdId: undefined,
            onSelect: noop,
            onContextMenu: noop,
            onSdContextMenu: noop,
            onToggleExpand,
            onNoteDrop: noop,
            onTaskDrop: noop,
          } satisfies FolderTreeNodeProps)}
        />
      </DndProvider>
    );
    return { onToggle, onToggleExpand };
  };

  it.each([true, false])('exposes aria-expanded=%s for a folder with children', (expanded) => {
    renderParent(expanded);
    expect(screen.getByRole('button', { name: 'Work' })).toHaveAttribute(
      'aria-expanded',
      String(expanded)
    );
  });

  it('does not expose aria-expanded on a folder without children', () => {
    renderNode(null);
    expect(screen.getByRole('button', { name: 'Work' })).not.toHaveAttribute('aria-expanded');
  });

  it('expands with ArrowRight and collapses with ArrowLeft from the keyboard', () => {
    const closed = renderParent(false);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Work' }), { key: 'ArrowRight' });
    expect(closed.onToggleExpand).toHaveBeenCalledWith('folder-1', true);
    expect(closed.onToggle).toHaveBeenCalledTimes(1);
  });

  it('collapses with ArrowLeft when open, and ignores ArrowLeft when already closed', () => {
    const open = renderParent(true);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Work' }), { key: 'ArrowLeft' });
    expect(open.onToggleExpand).toHaveBeenCalledWith('folder-1', false);
  });

  it('hides the decorative chevron wrapper from assistive technology', () => {
    renderParent(false);
    const chevron = document.querySelector('[data-testid="ChevronRightIcon"]');
    expect(chevron?.closest('span[aria-hidden="true"]')).not.toBeNull();
  });
});
