/**
 * FolderTreeUtils Tests
 *
 * Tests for filterTreeNodes utility function.
 */

import { type NodeModel } from '@minoru/react-dnd-treeview';
import {
  filterTreeNodes,
  buildTreeNodes,
  buildMultiSDTreeNodes,
  getFolderAndDescendantIds,
  isChannelsFolder,
  getChannelsFolderSdId,
} from '../FolderTreeUtils';
import type { FolderData, StorageDirectory } from '../FolderTreeUtils';

// Helper to build a simple folder
function folder(id: string, name: string, parentId: string | null = null): FolderData {
  return { id, name, parentId, sdId: 'sd1', order: 0, deleted: false };
}

describe('filterTreeNodes', () => {
  // Build a sample tree for most tests:
  // Root (0)
  //   ├── All Notes (special)
  //   ├── Work (folder)
  //   │   ├── Projects (folder)
  //   │   └── Meetings (folder)
  //   ├── Personal (folder)
  //   │   └── Journal (folder)
  //   └── Recently Deleted (special)
  const sampleFolders: FolderData[] = [
    folder('work', 'Work'),
    folder('projects', 'Projects', 'work'),
    folder('meetings', 'Meetings', 'work'),
    folder('personal', 'Personal'),
    folder('journal', 'Journal', 'personal'),
  ];
  let sampleTree: NodeModel[];

  beforeAll(() => {
    sampleTree = buildTreeNodes(sampleFolders);
  });

  it('should return all nodes unchanged when query is empty', () => {
    const result = filterTreeNodes(sampleTree, '');
    expect(result.filtered).toEqual(sampleTree);
    expect(result.expandedIds).toEqual([]);
  });

  it('should return all nodes unchanged when query is whitespace-only', () => {
    const result = filterTreeNodes(sampleTree, '   ');
    expect(result.filtered).toEqual(sampleTree);
    expect(result.expandedIds).toEqual([]);
  });

  it('should filter to matching folders plus their ancestors', () => {
    // "Projects" is under "Work" — both should appear
    const result = filterTreeNodes(sampleTree, 'projects');
    const ids = result.filtered.map((n) => n.id);
    expect(ids).toContain('projects');
    expect(ids).toContain('work'); // ancestor
    expect(ids).not.toContain('meetings');
    expect(ids).not.toContain('personal');
    expect(ids).not.toContain('journal');
  });

  it('should match case-insensitively', () => {
    const result = filterTreeNodes(sampleTree, 'WORK');
    const ids = result.filtered.map((n) => n.id);
    expect(ids).toContain('work');
  });

  it('should match as substring', () => {
    const result = filterTreeNodes(sampleTree, 'ject');
    const ids = result.filtered.map((n) => n.id);
    expect(ids).toContain('projects'); // "Pro*ject*s"
    expect(ids).toContain('work'); // ancestor of projects
  });

  it('should exclude special nodes (All Notes, Recently Deleted)', () => {
    const result = filterTreeNodes(sampleTree, 'all');
    const ids = result.filtered.map((n) => n.id);
    expect(ids).not.toContain('all-notes');
    expect(ids).not.toContain('recently-deleted');
  });

  it('should return empty array when no folders match', () => {
    const result = filterTreeNodes(sampleTree, 'zzzznonexistent');
    expect(result.filtered).toEqual([]);
    expect(result.expandedIds).toEqual([]);
  });

  it('should return expandedIds containing ancestor IDs for auto-expansion', () => {
    // "Journal" is under "Personal" — Personal should be in expandedIds
    const result = filterTreeNodes(sampleTree, 'journal');
    expect(result.expandedIds).toContain('personal');
    // Journal itself doesn't need expanding (it's a leaf)
  });

  it('should include matching parent and all its matching children', () => {
    // "Work" matches, so its children should also appear
    const result = filterTreeNodes(sampleTree, 'work');
    const ids = result.filtered.map((n) => n.id);
    expect(ids).toContain('work');
    // Children of a matching parent should be shown
    expect(ids).toContain('projects');
    expect(ids).toContain('meetings');
  });

  it('should handle root-level folder matching without needing ancestors', () => {
    const result = filterTreeNodes(sampleTree, 'personal');
    const ids = result.filtered.map((n) => n.id);
    expect(ids).toContain('personal');
    // Children of matching folder should appear
    expect(ids).toContain('journal');
    // No ancestor expansion needed for root-level match
  });

  describe('multi-SD mode', () => {
    // Build multi-SD tree:
    // Root (0)
    //   ├── sd-spacer-top
    //   ├── SD:sd1 ("Work SD")
    //   │   ├── All Notes (special)
    //   │   ├── Alpha (folder)
    //   │   └── Recently Deleted (special)
    //   ├── SD:sd2 ("Home SD")
    //   │   ├── All Notes (special)
    //   │   ├── Beta (folder)
    //   │   │   └── Gamma (folder)
    //   │   └── Recently Deleted (special)
    //   └── sd-spacer-bottom
    const sds: StorageDirectory[] = [
      { id: 'sd1', name: 'Work SD', path: '/work', created: 1, isActive: true },
      { id: 'sd2', name: 'Home SD', path: '/home', created: 2, isActive: false },
    ];
    const foldersBySd = new Map<string, FolderData[]>([
      [
        'sd1',
        [{ id: 'alpha', name: 'Alpha', parentId: null, sdId: 'sd1', order: 0, deleted: false }],
      ],
      [
        'sd2',
        [
          { id: 'beta', name: 'Beta', parentId: null, sdId: 'sd2', order: 0, deleted: false },
          { id: 'gamma', name: 'Gamma', parentId: 'beta', sdId: 'sd2', order: 0, deleted: false },
        ],
      ],
    ]);
    let multiTree: NodeModel[];

    beforeAll(() => {
      multiTree = buildMultiSDTreeNodes(sds, foldersBySd, 'sd1');
    });

    it('should flag encrypted SDs on their header node', () => {
      const tree = buildMultiSDTreeNodes(
        [
          { ...sds[0]!, encrypted: true },
          { ...sds[1]!, encrypted: false },
        ],
        foldersBySd,
        'sd1'
      );
      const enc = (id: string): unknown =>
        (tree.find((n) => n.id === id)?.data as { encrypted?: boolean }).encrypted;
      expect(enc('sd:sd1')).toBe(true);
      expect(enc('sd:sd2')).toBe(false);
    });

    it('should keep SD headers that contain matching folders', () => {
      const result = filterTreeNodes(multiTree, 'alpha');
      const ids = result.filtered.map((n) => n.id);
      expect(ids).toContain('sd:sd1'); // SD containing Alpha
      expect(ids).toContain('alpha');
      expect(ids).not.toContain('sd:sd2'); // SD without match
    });

    it('should remove SD headers with no matching folders', () => {
      const result = filterTreeNodes(multiTree, 'gamma');
      const ids = result.filtered.map((n) => n.id);
      expect(ids).toContain('sd:sd2');
      expect(ids).toContain('beta'); // ancestor
      expect(ids).toContain('gamma');
      expect(ids).not.toContain('sd:sd1'); // no match in this SD
    });

    it('should exclude SD spacers from filtered results', () => {
      const result = filterTreeNodes(multiTree, 'alpha');
      const ids = result.filtered.map((n) => n.id);
      expect(ids).not.toContain('sd-spacer-top');
      expect(ids).not.toContain('sd-spacer-bottom');
    });

    it('should include SD IDs in expandedIds', () => {
      const result = filterTreeNodes(multiTree, 'gamma');
      expect(result.expandedIds).toContain('sd:sd2');
      expect(result.expandedIds).toContain('beta');
    });
  });
});

describe('channels tree node (gh#131 Phase 4 UI rework)', () => {
  it('buildTreeNodes includes a "channels" node right after "all-notes" and before user folders', () => {
    const nodes = buildTreeNodes([folder('work', 'Work')]);
    const ids = nodes.map((n) => n.id);
    expect(ids).toContain('channels');
    expect(ids.indexOf('all-notes')).toBeLessThan(ids.indexOf('channels'));
    expect(ids.indexOf('channels')).toBeLessThan(ids.indexOf('work'));
    expect(ids.indexOf('channels')).toBeLessThan(ids.indexOf('recently-deleted'));
  });

  it('the "channels" node is not droppable', () => {
    const nodes = buildTreeNodes([]);
    const channelsNode = nodes.find((n) => n.id === 'channels');
    expect(channelsNode?.droppable).toBe(false);
  });

  it('buildMultiSDTreeNodes includes a per-SD "channels:<sdId>" node after "all-notes:<sdId>"', () => {
    const sds: StorageDirectory[] = [
      { id: 'sd1', name: 'Work SD', path: '/work', created: 1, isActive: true },
    ];
    const foldersBySd = new Map<string, FolderData[]>([
      [
        'sd1',
        [{ id: 'alpha', name: 'Alpha', parentId: null, sdId: 'sd1', order: 0, deleted: false }],
      ],
    ]);
    const nodes = buildMultiSDTreeNodes(sds, foldersBySd, 'sd1');
    const ids = nodes.map((n) => n.id);
    expect(ids).toContain('channels:sd1');
    expect(ids.indexOf('all-notes:sd1')).toBeLessThan(ids.indexOf('channels:sd1'));
    expect(ids.indexOf('channels:sd1')).toBeLessThan(ids.indexOf('alpha'));
    expect(ids.indexOf('channels:sd1')).toBeLessThan(ids.indexOf('recently-deleted:sd1'));
  });

  it('filterTreeNodes excludes "channels" nodes from search like other special nodes', () => {
    const nodes = buildTreeNodes([folder('work', 'Work')]);
    const result = filterTreeNodes(nodes, 'chan');
    expect(result.filtered.map((n) => n.id)).not.toContain('channels');
  });

  describe('isChannelsFolder', () => {
    it('returns true for "channels"', () => {
      expect(isChannelsFolder('channels')).toBe(true);
    });

    it('returns true for "channels:sd-123"', () => {
      expect(isChannelsFolder('channels:sd-123')).toBe(true);
    });

    it('returns false for other folder ids and null', () => {
      expect(isChannelsFolder('all-notes')).toBe(false);
      expect(isChannelsFolder('recently-deleted')).toBe(false);
      expect(isChannelsFolder('work')).toBe(false);
      expect(isChannelsFolder(null)).toBe(false);
    });
  });

  describe('getChannelsFolderSdId', () => {
    it('extracts the sdId from "channels:<sdId>"', () => {
      expect(getChannelsFolderSdId('channels:sd-123')).toBe('sd-123');
    });

    it('returns undefined for the single-SD "channels" node', () => {
      expect(getChannelsFolderSdId('channels')).toBeUndefined();
    });

    it('returns undefined for a non-channels folder id', () => {
      expect(getChannelsFolderSdId('work')).toBeUndefined();
    });
  });
});

describe('getFolderAndDescendantIds', () => {
  const tree = [folder('a', 'A'), folder('b', 'B', 'a'), folder('c', 'C', 'b'), folder('d', 'D')];

  it('includes the folder and all nested descendants', () => {
    expect(getFolderAndDescendantIds(tree, 'a').sort()).toEqual(['a', 'b', 'c']);
  });

  it('returns only the folder when it has no children', () => {
    expect(getFolderAndDescendantIds(tree, 'd')).toEqual(['d']);
  });
});
