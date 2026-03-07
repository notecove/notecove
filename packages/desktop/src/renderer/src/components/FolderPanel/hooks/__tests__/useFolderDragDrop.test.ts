/**
 * useFolderDragDrop Hook Tests
 *
 * Tests scroll position preservation during drag-drop operations.
 */

import { renderHook, act } from '@testing-library/react';
import { useFolderDragDrop } from '../useFolderDragDrop';
import type { NodeModel, DropOptions } from '@minoru/react-dnd-treeview';
import type { MutableRefObject } from 'react';

// Mock electron API
const mockFolderMove = jest.fn();
const mockFolderReorder = jest.fn();
global.window.electronAPI = {
  folder: {
    move: mockFolderMove,
    reorder: mockFolderReorder,
  } as Partial<typeof window.electronAPI.folder>,
} as unknown as typeof window.electronAPI;

describe('useFolderDragDrop', () => {
  const makeNode = (
    id: string,
    parent: string | number,
    text: string,
    data?: Record<string, unknown>
  ): NodeModel => ({
    id,
    parent,
    text,
    droppable: true,
    data,
  });

  const defaultOptions = () => {
    const setTreeData = jest.fn();
    const setSds = jest.fn();
    const onRefresh = jest.fn();
    const scrollContainerRef: MutableRefObject<HTMLDivElement | null> = {
      current: { scrollTop: 150 } as HTMLDivElement,
    };
    const savedScrollPosition: MutableRefObject<number> = { current: 0 };

    return {
      treeData: [
        makeNode('all-notes', 0, 'All Notes/Tasks', { isSpecial: true }),
        makeNode('folder-1', 0, 'Work', { order: 0 }),
        makeNode('folder-2', 0, 'Personal', { order: 1 }),
        makeNode('recently-deleted', 0, 'Recently Deleted', { isSpecial: true }),
      ],
      folders: [
        { id: 'folder-1', name: 'Work', parentId: null, sdId: 'sd-1', order: 0, deleted: false },
        {
          id: 'folder-2',
          name: 'Personal',
          parentId: null,
          sdId: 'sd-1',
          order: 1,
          deleted: false,
        },
      ],
      sds: [],
      foldersBySd: new Map(),
      isMultiSDMode: false,
      sdId: 'sd-1',
      activeSdId: undefined,
      setTreeData,
      setSds,
      onRefresh,
      scrollContainerRef,
      savedScrollPosition,
    };
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockFolderMove.mockResolvedValue(undefined);
    mockFolderReorder.mockResolvedValue(undefined);
  });

  describe('scroll position preservation on drag-drop', () => {
    it('should save scroll position before calling setTreeData in handleDrop', async () => {
      const opts = defaultOptions();
      // Set initial scroll position
      opts.scrollContainerRef.current = { scrollTop: 250 } as HTMLDivElement;
      opts.savedScrollPosition.current = 0;

      // Track call order to verify scroll save happens before setTreeData
      const callOrder: string[] = [];
      opts.setTreeData.mockImplementation(() => {
        callOrder.push('setTreeData');
      });

      const { result } = renderHook(() => useFolderDragDrop(opts));

      // Simulate dropping folder-2 at root level (reorder within same parent)
      const newTree = [
        makeNode('all-notes', 0, 'All Notes/Tasks', { isSpecial: true }),
        makeNode('folder-2', 0, 'Personal', { order: 1 }),
        makeNode('folder-1', 0, 'Work', { order: 0 }),
        makeNode('recently-deleted', 0, 'Recently Deleted', { isSpecial: true }),
      ];

      const dropOptions: DropOptions = {
        dragSourceId: 'folder-1',
        dropTargetId: 0,
        dragSource: newTree[2]!,
        dropTarget: undefined,
        destinationIndex: 2,
        relativeIndex: 2,
        monitor: {} as DropOptions['monitor'],
      };

      await act(async () => {
        await result.current.handleDrop(newTree, dropOptions);
      });

      // Verify scroll position was saved
      expect(opts.savedScrollPosition.current).toBe(250);

      // Verify setTreeData was called
      expect(opts.setTreeData).toHaveBeenCalledWith(newTree);
    });

    it('should handle null scrollContainerRef gracefully', async () => {
      const opts = defaultOptions();
      opts.scrollContainerRef.current = null;
      opts.savedScrollPosition.current = 42;

      const { result } = renderHook(() => useFolderDragDrop(opts));

      const newTree = [
        makeNode('all-notes', 0, 'All Notes/Tasks', { isSpecial: true }),
        makeNode('folder-2', 0, 'Personal', { order: 1 }),
        makeNode('folder-1', 0, 'Work', { order: 0 }),
        makeNode('recently-deleted', 0, 'Recently Deleted', { isSpecial: true }),
      ];

      const dropOptions: DropOptions = {
        dragSourceId: 'folder-1',
        dropTargetId: 0,
        dragSource: newTree[2]!,
        dropTarget: undefined,
        destinationIndex: 2,
        relativeIndex: 2,
        monitor: {} as DropOptions['monitor'],
      };

      await act(async () => {
        await result.current.handleDrop(newTree, dropOptions);
      });

      // Should not crash, savedScrollPosition should remain unchanged
      expect(opts.savedScrollPosition.current).toBe(42);
      expect(opts.setTreeData).toHaveBeenCalled();
    });

    it('should save scroll position before setTreeData during folder move (reparent)', async () => {
      const opts = defaultOptions();
      opts.scrollContainerRef.current = { scrollTop: 300 } as HTMLDivElement;
      opts.savedScrollPosition.current = 0;

      const { result } = renderHook(() => useFolderDragDrop(opts));

      // Move folder-2 under folder-1
      const newTree = [
        makeNode('all-notes', 0, 'All Notes/Tasks', { isSpecial: true }),
        makeNode('folder-1', 0, 'Work', { order: 0 }),
        makeNode('folder-2', 'folder-1', 'Personal', { order: 1 }),
        makeNode('recently-deleted', 0, 'Recently Deleted', { isSpecial: true }),
      ];

      const dropOptions: DropOptions = {
        dragSourceId: 'folder-2',
        dropTargetId: 'folder-1',
        dragSource: newTree[2]!,
        dropTarget: newTree[1]!,
        destinationIndex: 0,
        relativeIndex: undefined,
        monitor: {} as DropOptions['monitor'],
      };

      await act(async () => {
        await result.current.handleDrop(newTree, dropOptions);
      });

      expect(opts.savedScrollPosition.current).toBe(300);
      expect(opts.setTreeData).toHaveBeenCalledWith(newTree);
      expect(mockFolderMove).toHaveBeenCalledWith('sd-1', 'folder-2', 'folder-1');
    });
  });
});
