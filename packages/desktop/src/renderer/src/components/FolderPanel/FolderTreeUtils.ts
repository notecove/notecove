/**
 * FolderTree Utility Functions
 *
 * Extracted from FolderTree.tsx for modularity.
 * Contains tree building and sorting logic.
 */

import { type NodeModel } from '@minoru/react-dnd-treeview';

// ============================================================================
// Types
// ============================================================================

export interface FolderData {
  id: string;
  name: string;
  parentId: string | null;
  sdId: string;
  order: number;
  deleted: boolean;
}

export interface StorageDirectory {
  id: string;
  name: string;
  path: string;
  created: number;
  isActive: boolean;
  encrypted?: boolean;
}

// ============================================================================
// Sorting Functions
// ============================================================================

/**
 * Sort SDs by saved order. SDs not in savedOrder are appended at the end.
 */
export function sortSDsByOrder(sds: StorageDirectory[], savedOrder: string[]): StorageDirectory[] {
  const orderMap = new Map(savedOrder.map((id, index) => [id, index]));
  return [...sds].sort((a, b) => {
    const aOrder = orderMap.get(a.id) ?? Number.MAX_SAFE_INTEGER;
    const bOrder = orderMap.get(b.id) ?? Number.MAX_SAFE_INTEGER;
    if (aOrder !== bOrder) {
      return aOrder - bOrder;
    }
    // For SDs not in saved order, sort by creation time
    return a.created - b.created;
  });
}

/**
 * Custom sort comparator for tree nodes.
 * Ensures: "All Notes" first, "Recently Deleted" last, user folders by order field.
 * Works for both single-SD mode (e.g., "all-notes") and multi-SD mode (e.g., "all-notes:sd-123").
 * Exported for testing.
 */
export function sortNodes(a: NodeModel, b: NodeModel): number {
  const aId = String(a.id);
  const bId = String(b.id);

  // Check if nodes are special items
  const aIsAllNotes = aId === 'all-notes' || aId.startsWith('all-notes:');
  const bIsAllNotes = bId === 'all-notes' || bId.startsWith('all-notes:');
  const aIsChannels = isChannelsFolder(aId);
  const bIsChannels = isChannelsFolder(bId);
  const aIsRecentlyDeleted = aId === 'recently-deleted' || aId.startsWith('recently-deleted:');
  const bIsRecentlyDeleted = bId === 'recently-deleted' || bId.startsWith('recently-deleted:');
  const aIsSD = aId.startsWith('sd:');
  const bIsSD = bId.startsWith('sd:');
  const aIsSDSpacerTop = aId === 'sd-spacer-top';
  const bIsSDSpacerTop = bId === 'sd-spacer-top';
  const aIsSDSpacerBottom = aId === 'sd-spacer-bottom';
  const bIsSDSpacerBottom = bId === 'sd-spacer-bottom';

  // SD spacer top: always first at root level
  if (aIsSDSpacerTop && !bIsSDSpacerTop) return -1;
  if (!aIsSDSpacerTop && bIsSDSpacerTop) return 1;

  // SD spacer bottom: always last at root level
  if (aIsSDSpacerBottom && !bIsSDSpacerBottom) return 1;
  if (!aIsSDSpacerBottom && bIsSDSpacerBottom) return -1;

  // SD headers: keep their original order (don't sort among themselves)
  if (aIsSD && bIsSD) {
    return 0;
  }

  // "All Notes" always first (among siblings)
  if (aIsAllNotes && !bIsAllNotes) return -1;
  if (!aIsAllNotes && bIsAllNotes) return 1;

  // "Channels" always second, right after "All Notes" and before user folders
  if (aIsChannels && !bIsChannels) return -1;
  if (!aIsChannels && bIsChannels) return 1;

  // "Recently Deleted" always last (among siblings)
  if (aIsRecentlyDeleted && !bIsRecentlyDeleted) return 1;
  if (!aIsRecentlyDeleted && bIsRecentlyDeleted) return -1;

  // User folders: sort by order field (from backend), with name as fallback
  const aOrder = (a.data as { order?: number } | undefined)?.order ?? 0;
  const bOrder = (b.data as { order?: number } | undefined)?.order ?? 0;
  if (aOrder !== bOrder) {
    return aOrder - bOrder;
  }

  // Fallback to alphabetical (case-insensitive) for same order values
  return a.text.toLowerCase().localeCompare(b.text.toLowerCase());
}

/**
 * Sort tree nodes by parent group, applying sortNodes within each parent.
 * This is used when sort={false} on the Tree component to maintain our custom ordering.
 */
function sortTreeNodesByParent(nodes: NodeModel[]): NodeModel[] {
  // Group nodes by parent
  const byParent = new Map<string | number, NodeModel[]>();
  for (const node of nodes) {
    const parentKey = node.parent;
    if (!byParent.has(parentKey)) {
      byParent.set(parentKey, []);
    }
    const parentArray = byParent.get(parentKey);
    if (parentArray) {
      parentArray.push(node);
    }
  }

  // Sort each parent's children
  for (const children of byParent.values()) {
    children.sort(sortNodes);
  }

  // Flatten back, maintaining parent order (root first, then children in sorted order)
  const result: NodeModel[] = [];
  const visited = new Set<string | number>();

  function addNodeAndChildren(nodeId: string | number): void {
    if (visited.has(nodeId)) return;
    visited.add(nodeId);

    const children = byParent.get(nodeId) ?? [];
    for (const child of children) {
      result.push(child);
      addNodeAndChildren(child.id);
    }
  }

  // Start from root (parent: 0)
  addNodeAndChildren(0);

  return result;
}

// ============================================================================
// Tree Building Functions
// ============================================================================

/**
 * Transform flat folder list into react-dnd-treeview NodeModel format (Single SD mode)
 * Returns nodes pre-sorted for use with sort={false} on Tree component.
 */
export function buildTreeNodes(folders: FolderData[]): NodeModel[] {
  const nodes: NodeModel[] = [];

  // Add special UI-only items
  nodes.push({
    id: 'all-notes',
    parent: 0,
    text: 'All Notes/Tasks',
    droppable: true, // Droppable to allow moving folders to root level (like Apple Notes)
    data: { isSpecial: true, noExpand: true }, // But don't show expand/collapse button
  });

  // Add "Channels" nav row (gh#131 Phase 4): a navigation destination, not an
  // expandable list of individual channels — selecting it swaps the middle
  // pane to the channel browser, mirroring how "Recently Deleted" swaps it
  // to the deleted-notes view.
  nodes.push({
    id: 'channels',
    parent: 0,
    text: 'Channels',
    droppable: false,
    data: { isSpecial: true, isChannels: true },
  });

  // Add user folders - root folders (parentId === null) go at top level, not under "All Notes"
  for (const folder of folders) {
    nodes.push({
      id: folder.id,
      parent: folder.parentId ?? 0, // Root folders go at top level (parent: 0)
      text: folder.name,
      droppable: true,
      data: {
        order: folder.order,
        sdId: folder.sdId,
        isSpecial: false,
      },
    });
  }

  // Add "Recently Deleted" at the end
  nodes.push({
    id: 'recently-deleted',
    parent: 0,
    text: 'Recently Deleted',
    droppable: false,
    data: { isSpecial: true },
  });

  // Pre-sort nodes for use with sort={false}
  return sortTreeNodesByParent(nodes);
}

/**
 * Build tree nodes for multi-SD mode
 * Structure:
 * - SD 1 (collapsible)
 *   - All Notes
 *   - User folders
 *   - Recently Deleted
 * - SD 2 (collapsible)
 *   - All Notes
 *   - User folders
 *   - Recently Deleted
 */
export function buildMultiSDTreeNodes(
  sds: StorageDirectory[],
  foldersBySd: Map<string, FolderData[]>,
  activeSdId?: string
): NodeModel[] {
  const nodes: NodeModel[] = [];

  // Add invisible spacer at the top for SD reordering drop target
  // This allows dropping before the first SD
  if (sds.length > 0) {
    nodes.push({
      id: 'sd-spacer-top',
      parent: 0,
      text: '',
      droppable: true,
      data: {
        isSDSpacer: true,
        position: 'top',
      },
    });
  }

  for (const sd of sds) {
    // Add SD as top-level node
    // NOTE: droppable must be true for the library to allow reordering of child nodes
    // (the library checks parent.droppable when calculating edge drop targets)
    // We control actual drop behavior in canDrop callback
    nodes.push({
      id: `sd:${sd.id}`,
      parent: 0,
      text: sd.name,
      droppable: true,
      data: {
        isSD: true,
        sdId: sd.id,
        isActive: sd.id === activeSdId,
        path: sd.path,
        encrypted: sd.encrypted === true,
      },
    });

    // Add "All Notes" under this SD
    nodes.push({
      id: `all-notes:${sd.id}`,
      parent: `sd:${sd.id}`,
      text: 'All Notes/Tasks',
      droppable: true,
      data: {
        isSpecial: true,
        noExpand: true,
        sdId: sd.id,
      },
    });

    // Add "Channels" nav row under this SD (gh#131 Phase 4)
    nodes.push({
      id: `channels:${sd.id}`,
      parent: `sd:${sd.id}`,
      text: 'Channels',
      droppable: false,
      data: {
        isSpecial: true,
        isChannels: true,
        sdId: sd.id,
      },
    });

    // Add user folders under this SD
    const folders = foldersBySd.get(sd.id) ?? [];
    for (const folder of folders) {
      nodes.push({
        id: folder.id,
        parent: folder.parentId ?? `sd:${sd.id}`, // Root folders go under SD
        text: folder.name,
        droppable: true,
        data: {
          order: folder.order,
          sdId: sd.id,
          isSpecial: false,
        },
      });
    }

    // Add "Recently Deleted" under this SD
    nodes.push({
      id: `recently-deleted:${sd.id}`,
      parent: `sd:${sd.id}`,
      text: 'Recently Deleted',
      droppable: false,
      data: {
        isSpecial: true,
        sdId: sd.id,
      },
    });
  }

  // Add invisible spacer at the bottom for SD reordering drop target
  // This allows dropping after the last SD
  if (sds.length > 0) {
    nodes.push({
      id: 'sd-spacer-bottom',
      parent: 0,
      text: '',
      droppable: true,
      data: {
        isSDSpacer: true,
        position: 'bottom',
      },
    });
  }

  // Pre-sort nodes for use with sort={false}
  return sortTreeNodesByParent(nodes);
}

// ============================================================================
// Filtering Functions
// ============================================================================

interface FilterResult {
  filtered: NodeModel[];
  expandedIds: string[];
}

/**
 * Filter tree nodes by search query.
 * Returns matching user folders + their ancestors (to maintain hierarchy),
 * plus all descendants of matching folders (so the user sees the full subtree).
 * Special nodes (All Notes, Recently Deleted, spacers) are excluded.
 * SD headers are kept only if they contain matching folders.
 */
export function filterTreeNodes(nodes: NodeModel[], query: string): FilterResult {
  const trimmed = query.trim();
  if (!trimmed) {
    return { filtered: nodes, expandedIds: [] };
  }

  const lowerQuery = trimmed.toLowerCase();

  // Build lookup maps
  const nodeById = new Map<string | number, NodeModel>();
  for (const node of nodes) {
    nodeById.set(node.id, node);
  }

  const isSpecialNode = (id: string | number): boolean => {
    const sid = String(id);
    return (
      sid === 'all-notes' ||
      sid.startsWith('all-notes:') ||
      isChannelsFolder(sid) ||
      sid === 'recently-deleted' ||
      sid.startsWith('recently-deleted:') ||
      sid === 'sd-spacer-top' ||
      sid === 'sd-spacer-bottom'
    );
  };

  const isSDNode = (id: string | number): boolean => String(id).startsWith('sd:');

  // Find user folders that match the query
  const matchingIds = new Set<string | number>();
  for (const node of nodes) {
    if (isSpecialNode(node.id) || isSDNode(node.id)) continue;
    if (node.text.toLowerCase().includes(lowerQuery)) {
      matchingIds.add(node.id);
    }
  }

  if (matchingIds.size === 0) {
    return { filtered: [], expandedIds: [] };
  }

  // Collect ancestors of matching nodes (walk up to root)
  const ancestorIds = new Set<string | number>();
  for (const id of matchingIds) {
    let current = nodeById.get(id);
    while (current && current.parent !== 0) {
      const parent = nodeById.get(current.parent);
      if (parent) {
        ancestorIds.add(parent.id);
      }
      current = parent;
    }
  }

  // Build children-by-parent index for descendant collection
  const childrenByParent = new Map<string | number, NodeModel[]>();
  for (const node of nodes) {
    const siblings = childrenByParent.get(node.parent);
    if (siblings) {
      siblings.push(node);
    } else {
      childrenByParent.set(node.parent, [node]);
    }
  }

  // Collect all descendants of matching nodes (show full subtree)
  const descendantIds = new Set<string | number>();
  function collectDescendants(parentId: string | number): void {
    const children = childrenByParent.get(parentId) ?? [];
    for (const child of children) {
      if (!isSpecialNode(child.id)) {
        descendantIds.add(child.id);
        collectDescendants(child.id);
      }
    }
  }
  for (const id of matchingIds) {
    collectDescendants(id);
  }

  // Combined set: matching + ancestors + descendants
  const includeIds = new Set<string | number>([...matchingIds, ...ancestorIds, ...descendantIds]);

  // For SD nodes: include only if they contain included folders
  const sdIdsToInclude = new Set<string | number>();
  for (const node of nodes) {
    if (isSDNode(node.id)) {
      const sdChildren = childrenByParent.get(node.id) ?? [];
      if (sdChildren.some((child) => includeIds.has(child.id))) {
        sdIdsToInclude.add(node.id);
      }
    }
  }

  // Build filtered list preserving original order
  const filtered = nodes.filter((node) => includeIds.has(node.id) || sdIdsToInclude.has(node.id));

  // expandedIds: ancestors + SD nodes that need to be open to reveal matches
  const expandedIds: string[] = [];
  for (const id of ancestorIds) {
    if (!isSpecialNode(id)) {
      expandedIds.push(String(id));
    }
  }
  for (const id of sdIdsToInclude) {
    expandedIds.push(String(id));
  }

  return { filtered, expandedIds };
}

/**
 * Check if a folder id represents the "Channels" virtual nav node (gh#131
 * Phase 4), in either single-SD ("channels") or multi-SD ("channels:sdId")
 * form. Mirrors @notecove/shared's isRecentlyDeletedFolder.
 */
export function isChannelsFolder(folderId: string | null): boolean {
  if (!folderId) return false;
  return folderId === 'channels' || folderId.startsWith('channels:');
}

/** Extracts the SD id from a multi-SD "channels:<sdId>" folder id, or undefined otherwise. */
export function getChannelsFolderSdId(folderId: string): string | undefined {
  if (!folderId.startsWith('channels:')) return undefined;
  return folderId.slice('channels:'.length);
}

/** The folder's own id plus the ids of everything nested under it (invalid move targets). */
export function getFolderAndDescendantIds(folders: FolderData[], folderId: string): string[] {
  const ids = [folderId];
  for (let i = 0; i < ids.length; i++) {
    for (const f of folders) {
      if (f.parentId === ids[i] && !ids.includes(f.id)) ids.push(f.id);
    }
  }
  return ids;
}
