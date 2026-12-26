/**
 * FolderTreeNode Component Tests
 *
 * Tests for individual tree node rendering, focusing on consistent icon
 * layout across all node types.
 */

import React from 'react';
import { render, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import type { NodeModel } from '@minoru/react-dnd-treeview';

import { FolderTreeNode, type FolderTreeNodeProps } from '../FolderTreeNode';

function renderWithDnd(ui: React.ReactElement) {
  return render(<DndProvider backend={HTML5Backend}>{ui}</DndProvider>);
}

const noop = () => {};

function makeProps(
  node: NodeModel,
  overrides: Partial<FolderTreeNodeProps> = {}
): FolderTreeNodeProps {
  return {
    node,
    depth: 0,
    isDropTarget: false,
    handleRef: React.createRef<HTMLDivElement>(),
    onToggle: noop,
    selectedFolderId: null,
    expandedFolderIds: [],
    treeData: [node],
    noteCounts: new Map(),
    isMultiSDMode: false,
    activeSdId: undefined,
    onSelect: noop,
    onContextMenu: noop,
    onSdContextMenu: noop,
    onToggleExpand: noop,
    onNoteDrop: noop,
    onTaskDrop: noop,
    ...overrides,
  };
}

const regularFolder: NodeModel = {
  id: 'folder-1',
  parent: 0,
  text: 'Work',
  droppable: true,
  data: { isSpecial: false, sdId: 'sd-1' },
};

const recentlyDeletedNode: NodeModel = {
  id: 'recently-deleted',
  parent: 0,
  text: 'Recently Deleted',
  droppable: false,
  data: { isSpecial: true },
};

const channelsNode: NodeModel = {
  id: 'channels',
  parent: 0,
  text: 'Channels',
  droppable: false,
  data: { isSpecial: true, isChannels: true },
};

const sdNode: NodeModel = {
  id: 'sd:sd-1',
  parent: 0,
  text: 'My Storage',
  droppable: true,
  data: { isSD: true, sdId: 'sd-1', isActive: false },
};

const activeSdNode: NodeModel = {
  id: 'sd:sd-1',
  parent: 0,
  text: 'My Storage',
  droppable: true,
  data: { isSD: true, sdId: 'sd-1', isActive: true },
};

describe('FolderTreeNode icon rendering', () => {
  it('renders an icon (SVG) for regular folder nodes', () => {
    const { container } = renderWithDnd(<FolderTreeNode {...makeProps(regularFolder)} />);
    const svgs = container.querySelectorAll('svg');
    expect(svgs.length).toBeGreaterThan(0);
  });

  it('renders an icon (SVG) for Recently Deleted node', () => {
    // Before fix: icon is null for droppable:false nodes → 0 SVGs → test FAILS
    // After fix: DeleteIcon renders → test PASSES
    const { container } = renderWithDnd(<FolderTreeNode {...makeProps(recentlyDeletedNode)} />);
    const svgs = container.querySelectorAll('svg');
    expect(svgs.length).toBeGreaterThan(0);
  });

  it('Recently Deleted renders the same number of icons as a regular folder', () => {
    // Both should have exactly one icon in the icon slot for consistent alignment
    const { container: folderContainer } = renderWithDnd(
      <FolderTreeNode {...makeProps(regularFolder)} />
    );
    const { container: deletedContainer } = renderWithDnd(
      <FolderTreeNode {...makeProps(recentlyDeletedNode)} />
    );

    const folderSvgs = folderContainer.querySelectorAll('svg');
    const deletedSvgs = deletedContainer.querySelectorAll('svg');

    expect(deletedSvgs.length).toBe(folderSvgs.length);
  });

  it('renders a distinct (non-Delete) icon for the "Channels" nav node', () => {
    // The Channels node is not droppable, like Recently Deleted, but it is a
    // navigation destination (channel browser), not a delete view — it must
    // not fall through to DeleteIcon (gh#131 Phase 4 UI rework).
    const { container } = renderWithDnd(<FolderTreeNode {...makeProps(channelsNode)} />);
    expect(container.querySelector('[data-testid="folder-tree-node-icon-delete"]')).toBeNull();
    expect(
      container.querySelector('[data-testid="folder-tree-node-icon-channels"]')
    ).not.toBeNull();
  });
});

describe('FolderTreeNode borderLeft consistency', () => {
  // Note: MUI sx styles are compiled to Emotion CSS classes, not inline styles,
  // so borderLeft values cannot be asserted via getComputedStyle in JSDOM.
  // The borderLeft fix (always borderLeft:3, toggle color only) is verified visually.
  // This test suite documents the expected rendering behaviour around SD nodes.

  it('renders active SD node without throwing', () => {
    expect(() => {
      renderWithDnd(
        <FolderTreeNode
          {...makeProps(activeSdNode, {
            isMultiSDMode: true,
            activeSdId: 'sd-1',
            treeData: [activeSdNode],
          })}
        />
      );
    }).not.toThrow();
  });

  it('renders non-active SD node without throwing', () => {
    expect(() => {
      renderWithDnd(
        <FolderTreeNode
          {...makeProps(sdNode, {
            isMultiSDMode: true,
            activeSdId: 'sd-2', // different SD is active
            treeData: [sdNode],
          })}
        />
      );
    }).not.toThrow();
  });
});

function mockClipping(clipped: boolean): void {
  jest.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(clipped ? 600 : 100);
  jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(100);
  jest.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(100);
  jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(100);
}

describe('FolderTreeNode hover title', () => {
  afterEach(() => jest.restoreAllMocks());

  it('shows the full folder name on hover when clipped', () => {
    mockClipping(true);
    const { getByText } = renderWithDnd(<FolderTreeNode {...makeProps(regularFolder)} />);
    const name = getByText('Work');
    fireEvent.mouseEnter(name);
    expect(name.closest('.MuiTypography-root')).toHaveAttribute('title', 'Work');
  });

  it('adds no title when not clipped', () => {
    mockClipping(false);
    const { getByText } = renderWithDnd(<FolderTreeNode {...makeProps(regularFolder)} />);
    const name = getByText('Work');
    fireEvent.mouseEnter(name);
    expect(name.closest('.MuiTypography-root')).not.toHaveAttribute('title');
  });
});
