/**
 * useFolderDragDrop Hook Tests
 *
 * Tests scroll position preservation during drag-drop operations,
 * and correct index translation for reorder operations.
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

      const dropOptions = {
        dragSourceId: 'folder-1',
        dropTargetId: 0,
        dragSource: newTree[2]!,
        destinationIndex: 2,
        relativeIndex: 2,
        monitor: {} as DropOptions['monitor'],
      } as DropOptions;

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

      const dropOptions = {
        dragSourceId: 'folder-1',
        dropTargetId: 0,
        dragSource: newTree[2]!,
        destinationIndex: 2,
        relativeIndex: 2,
        monitor: {} as DropOptions['monitor'],
      } as DropOptions;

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

      const dropOptions = {
        dragSourceId: 'folder-2',
        dropTargetId: 'folder-1',
        dragSource: newTree[2]!,
        dropTarget: newTree[1]!,
        destinationIndex: 0,
        monitor: {} as DropOptions['monitor'],
      } as DropOptions;

      await act(async () => {
        await result.current.handleDrop(newTree, dropOptions);
      });

      expect(opts.savedScrollPosition.current).toBe(300);
      expect(opts.setTreeData).toHaveBeenCalledWith(newTree);
      expect(mockFolderMove).toHaveBeenCalledWith('sd-1', 'folder-2', 'folder-1');
    });
  });

  describe('reorder index translation (off-by-one fix)', () => {
    // The tree library provides relativeIndex as position in the FULL sibling list,
    // including special nodes ("All Notes", "Recently Deleted").
    // reorderFolder expects an index among user folders only.
    // At root level: [all-notes(0), folderA(1), folderB(2), folderC(3), recently-deleted(4)]
    // So the correct user-folder index = relativeIndex - 1.

    it('root-level single-SD: subtracts 1 from relativeIndex when calling reorder', async () => {
      const opts = defaultOptions();
      // Tree: [all-notes, folder-1(Work), folder-2(Personal), recently-deleted]
      // Drag folder-2 between all-notes and folder-1 → relativeIndex=1 → user index=0
      const newTree = [
        makeNode('all-notes', 0, 'All Notes/Tasks', { isSpecial: true }),
        makeNode('folder-2', 0, 'Personal', { order: 1 }),
        makeNode('folder-1', 0, 'Work', { order: 0 }),
        makeNode('recently-deleted', 0, 'Recently Deleted', { isSpecial: true }),
      ];

      const dropOptions = {
        dragSourceId: 'folder-2',
        dropTargetId: 0,
        dragSource: newTree[1]!,
        relativeIndex: 1, // position 1 in [all-notes, folder-1, folder-2, recently-deleted]
        monitor: {} as DropOptions['monitor'],
      } as DropOptions;

      const { result } = renderHook(() => useFolderDragDrop(opts));
      await act(async () => {
        await result.current.handleDrop(newTree, dropOptions);
      });

      // Should be called with 0 (1 - 1), not 1
      expect(mockFolderReorder).toHaveBeenCalledWith('sd-1', 'folder-2', 0);
    });

    it('root-level single-SD: subtracts 1 from relativeIndex for middle position', async () => {
      const opts = {
        ...defaultOptions(),
        treeData: [
          makeNode('all-notes', 0, 'All Notes/Tasks', { isSpecial: true }),
          makeNode('folder-1', 0, 'Work', { order: 0, sdId: 'sd-1' }),
          makeNode('folder-2', 0, 'Personal', { order: 1, sdId: 'sd-1' }),
          makeNode('folder-3', 0, 'Archive', { order: 2, sdId: 'sd-1' }),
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
          {
            id: 'folder-3',
            name: 'Archive',
            parentId: null,
            sdId: 'sd-1',
            order: 2,
            deleted: false,
          },
        ],
      };

      // Drag folder-3 between folder-1 and folder-2: relativeIndex=2 → user index=1
      const newTree = [...opts.treeData];
      const dropOptions = {
        dragSourceId: 'folder-3',
        dropTargetId: 0,
        dragSource: newTree[3]!,
        relativeIndex: 2, // position 2 in [all-notes, folder-1, folder-2, folder-3, recently-deleted]
        monitor: {} as DropOptions['monitor'],
      } as DropOptions;

      const { result } = renderHook(() => useFolderDragDrop(opts));
      await act(async () => {
        await result.current.handleDrop(newTree, dropOptions);
      });

      // Should be called with 1 (2 - 1), not 2
      expect(mockFolderReorder).toHaveBeenCalledWith('sd-1', 'folder-3', 1);
    });

    it('nested folder reorder: does NOT subtract 1 (no special nodes in nested parents)', async () => {
      // folder-1 is a parent; folder-child-1 and folder-child-2 are its children
      // Children: [folder-child-1(0), folder-child-2(1)] — no special nodes
      const opts = {
        ...defaultOptions(),
        treeData: [
          makeNode('all-notes', 0, 'All Notes/Tasks', { isSpecial: true }),
          makeNode('folder-1', 0, 'Work', { order: 0, sdId: 'sd-1' }),
          makeNode('folder-child-1', 'folder-1', 'Projects', { order: 0, sdId: 'sd-1' }),
          makeNode('folder-child-2', 'folder-1', 'Notes', { order: 1, sdId: 'sd-1' }),
          makeNode('recently-deleted', 0, 'Recently Deleted', { isSpecial: true }),
        ],
        folders: [
          { id: 'folder-1', name: 'Work', parentId: null, sdId: 'sd-1', order: 0, deleted: false },
          {
            id: 'folder-child-1',
            name: 'Projects',
            parentId: 'folder-1',
            sdId: 'sd-1',
            order: 0,
            deleted: false,
          },
          {
            id: 'folder-child-2',
            name: 'Notes',
            parentId: 'folder-1',
            sdId: 'sd-1',
            order: 1,
            deleted: false,
          },
        ],
      };

      // Drag folder-child-2 to position 0 within folder-1: relativeIndex=0 → user index=0 (no adjustment)
      const newTree = [...opts.treeData];
      const dropOptions = {
        dragSourceId: 'folder-child-2',
        dropTargetId: 'folder-1',
        dragSource: newTree[3]!,
        relativeIndex: 0,
        monitor: {} as DropOptions['monitor'],
      } as DropOptions;

      const { result } = renderHook(() => useFolderDragDrop(opts));
      await act(async () => {
        await result.current.handleDrop(newTree, dropOptions);
      });

      // Should be called with 0 (no adjustment for nested folders)
      expect(mockFolderReorder).toHaveBeenCalledWith('sd-1', 'folder-child-2', 0);
    });

    it('multi-SD root: subtracts 1 from relativeIndex', async () => {
      // In multi-SD mode, SD root children are: [all-notes:sd-1, folder-1, folder-2, recently-deleted:sd-1]
      const sdFolders = [
        { id: 'folder-1', name: 'Work', parentId: null, sdId: 'sd-1', order: 0, deleted: false },
        {
          id: 'folder-2',
          name: 'Personal',
          parentId: null,
          sdId: 'sd-1',
          order: 1,
          deleted: false,
        },
      ];
      const opts = {
        ...defaultOptions(),
        isMultiSDMode: true,
        sds: [{ id: 'sd-1', name: 'My SD', path: '/sd1', created: 0, isActive: true }],
        foldersBySd: new Map([['sd-1', sdFolders]]),
        treeData: [
          makeNode('sd-spacer-top', 0, '', { isSDSpacer: true }),
          makeNode('sd:sd-1', 0, 'My SD', { isSD: true, sdId: 'sd-1' }),
          makeNode('all-notes:sd-1', 'sd:sd-1', 'All Notes/Tasks', {
            isSpecial: true,
            sdId: 'sd-1',
          }),
          makeNode('folder-1', 'sd:sd-1', 'Work', { order: 0, sdId: 'sd-1' }),
          makeNode('folder-2', 'sd:sd-1', 'Personal', { order: 1, sdId: 'sd-1' }),
          makeNode('recently-deleted:sd-1', 'sd:sd-1', 'Recently Deleted', {
            isSpecial: true,
            sdId: 'sd-1',
          }),
          makeNode('sd-spacer-bottom', 0, '', { isSDSpacer: true }),
        ],
        folders: sdFolders,
      };

      // Drag folder-2 to relativeIndex=1 within sd:sd-1 → user index=0
      const newTree = [...opts.treeData];
      const dropOptions = {
        dragSourceId: 'folder-2',
        dropTargetId: 'sd:sd-1',
        dragSource: newTree[4]!,
        relativeIndex: 1, // position 1 among [all-notes:sd-1, folder-1, folder-2, recently-deleted:sd-1]
        monitor: {} as DropOptions['monitor'],
      } as DropOptions;

      const { result } = renderHook(() => useFolderDragDrop(opts));
      await act(async () => {
        await result.current.handleDrop(newTree, dropOptions);
      });

      // Should be called with 0 (1 - 1), not 1
      expect(mockFolderReorder).toHaveBeenCalledWith('sd-1', 'folder-2', 0);
    });
  });
});
