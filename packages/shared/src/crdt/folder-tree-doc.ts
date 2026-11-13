import * as Y from 'yjs';
import type { EntityId, FolderData } from '../types.js';
import type { UpdateOrigin } from './update-origin.js';

/**
 * CRDT document for folder tree within a single Sync Directory (SD)
 * Each SD has its own independent folder hierarchy
 */
export class FolderTreeDoc {
  readonly doc: Y.Doc;
  readonly folders: Y.Map<Y.Map<unknown>>;
  private _entryCountHighWaterMark = 0;

  constructor(sdId: string) {
    this.doc = new Y.Doc({ guid: `folder-tree:${sdId}` });
    this.folders = this.doc.getMap('folders');
    this._observeEntryCount();
  }

  private _observeEntryCount(): void {
    this.folders.observe(() => {
      const current = this.folders.size;
      if (current > this._entryCountHighWaterMark) {
        this._entryCountHighWaterMark = current;
      }
    });
  }

  /**
   * Create a new folder
   * @param folder Folder data
   * @param origin Optional origin for the transaction (e.g., 'load' to prevent persistence)
   */
  createFolder(folder: FolderData, origin?: UpdateOrigin): void {
    this.doc.transact(() => {
      const folderMap = new Y.Map<unknown>();
      folderMap.set('id', folder.id);
      folderMap.set('name', folder.name);
      folderMap.set('parentId', folder.parentId);
      folderMap.set('sdId', folder.sdId);
      folderMap.set('order', folder.order);
      folderMap.set('deleted', folder.deleted);

      this.folders.set(folder.id, folderMap);
    }, origin);
  }

  /**
   * Update an existing folder
   */
  updateFolder(folderId: EntityId, updates: Partial<Omit<FolderData, 'id' | 'sdId'>>): void {
    const folder = this.folders.get(folderId);
    if (!folder) {
      throw new Error(`Folder ${folderId} not found`);
    }

    this.doc.transact(() => {
      if (updates.name !== undefined) {
        folder.set('name', updates.name);
      }
      if (updates.parentId !== undefined) {
        folder.set('parentId', updates.parentId);
      }
      if (updates.order !== undefined) {
        folder.set('order', updates.order);
      }
      if (updates.deleted !== undefined) {
        folder.set('deleted', updates.deleted);
      }
    }, 'user');
  }

  /**
   * Get a folder by ID
   */
  getFolder(folderId: EntityId): FolderData | null {
    const folderMap = this.folders.get(folderId);
    if (!folderMap) {
      return null;
    }

    return {
      id: folderMap.get('id') as EntityId,
      name: folderMap.get('name') as string,
      parentId: (folderMap.get('parentId') as EntityId | null) ?? null,
      sdId: folderMap.get('sdId') as string,
      order: folderMap.get('order') as number,
      deleted: folderMap.get('deleted') as boolean,
    };
  }

  /**
   * Get all folders (including deleted)
   */
  getAllFolders(): FolderData[] {
    const result: FolderData[] = [];
    this.folders.forEach((folderMap) => {
      result.push({
        id: folderMap.get('id') as EntityId,
        name: folderMap.get('name') as string,
        parentId: (folderMap.get('parentId') as EntityId | null) ?? null,
        sdId: folderMap.get('sdId') as string,
        order: folderMap.get('order') as number,
        deleted: folderMap.get('deleted') as boolean,
      });
    });
    return result;
  }

  /**
   * Get all non-deleted folders, sorted by order field (with name as secondary sort)
   */
  getActiveFolders(): FolderData[] {
    return this.getAllFolders()
      .filter((f) => !f.deleted)
      .sort((a, b) => {
        // Primary sort by order
        if (a.order !== b.order) {
          return a.order - b.order;
        }
        // Secondary sort by name (case-insensitive) for stability
        return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
      });
  }

  /**
   * Get root-level folders (parentId === null)
   */
  getRootFolders(): FolderData[] {
    return this.getActiveFolders().filter((f) => f.parentId === null);
  }

  /**
   * Get child folders of a parent
   */
  getChildFolders(parentId: EntityId): FolderData[] {
    return this.getActiveFolders().filter((f) => f.parentId === parentId);
  }

  /**
   * Get all descendant folders (children, grandchildren, etc.)
   * Returns folders in breadth-first order
   */
  getDescendants(folderId: EntityId): FolderData[] {
    const allFolders = this.getAllFolders();
    const descendants: FolderData[] = [];
    const queue: EntityId[] = [folderId];

    while (queue.length > 0) {
      const currentId = queue.shift();
      if (currentId === undefined) {
        break;
      }
      // Find all direct children of the current folder
      const children = allFolders.filter(
        (f) => f.parentId === currentId && !f.deleted && f.id !== folderId
      );
      for (const child of children) {
        descendants.push(child);
        queue.push(child.id);
      }
    }

    return descendants;
  }

  /**
   * Check if a folder has any deleted ancestor.
   * Returns false for folders whose parent ID is set but the parent doesn't exist in the
   * CRDT (orphaned by a bug) — those are treated as root-level rather than hidden.
   * Returns true only when an ancestor is explicitly soft-deleted.
   */
  hasDeletedAncestor(folderId: EntityId, folderMap?: Map<EntityId, FolderData>): boolean {
    const map = folderMap ?? new Map(this.getAllFolders().map((f) => [f.id, f]));
    const visited = new Set<EntityId>();
    let currentId: EntityId | null = folderId;

    while (currentId !== null) {
      if (visited.has(currentId)) {
        return true; // Cycle detected — treat as invalid ancestry
      }
      visited.add(currentId);

      const folder = map.get(currentId);
      if (!folder) {
        // The folder itself doesn't exist in the CRDT — treat as invalid.
        return true;
      }

      if (folder.parentId === null) {
        return false;
      }

      const parent = map.get(folder.parentId);
      if (!parent) {
        // Parent ID is set but parent doesn't exist — folder is an orphan (e.g. parent
        // was created by an early bug and never made it into the CRDT). Treat as
        // root-level rather than hiding it.
        return false;
      }

      if (parent.deleted) {
        return true;
      }

      currentId = parent.id;
    }

    return false;
  }

  /**
   * Get all visible folders (non-deleted AND without deleted ancestors)
   * This filters out both directly deleted folders and orphaned children
   */
  getVisibleFolders(): FolderData[] {
    const allFolders = this.getAllFolders();
    const folderMap = new Map(allFolders.map((f) => [f.id, f]));
    return allFolders
      .filter((f) => !f.deleted && !this.hasDeletedAncestor(f.id, folderMap))
      .sort((a, b) => {
        // Primary sort by order
        if (a.order !== b.order) {
          return a.order - b.order;
        }
        // Secondary sort by name (case-insensitive) for stability
        return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
      });
  }

  /**
   * Mark folder as deleted (soft delete)
   */
  deleteFolder(folderId: EntityId): void {
    this.updateFolder(folderId, { deleted: true });
  }

  /**
   * Get siblings of a folder (folders with the same parentId, including itself)
   */
  getSiblings(folderId: EntityId): FolderData[] {
    const folder = this.getFolder(folderId);
    if (!folder) {
      return [];
    }

    return this.getActiveFolders().filter((f) => f.parentId === folder.parentId);
  }

  /**
   * Reorder a folder to a new position among its siblings.
   * This renumbers all siblings to maintain consecutive order values (0, 1, 2, ...).
   *
   * @param folderId The folder to reorder
   * @param newIndex The new position (0-based) among siblings
   */
  reorderFolder(folderId: EntityId, newIndex: number): void {
    const folder = this.getFolder(folderId);
    if (!folder) {
      throw new Error(`Folder ${folderId} not found`);
    }

    // Get all siblings (including this folder), sorted by current order
    const siblings = this.getSiblings(folderId).sort((a, b) => a.order - b.order);

    if (siblings.length <= 1) {
      // Single folder or no siblings - ensure order is 0
      this.updateFolder(folderId, { order: 0 });
      return;
    }

    // Clamp newIndex to valid range
    const clampedIndex = Math.max(0, Math.min(newIndex, siblings.length - 1));

    // Remove the folder from its current position
    const currentIndex = siblings.findIndex((f) => f.id === folderId);
    if (currentIndex === -1) {
      return; // Shouldn't happen, but safety check
    }

    // Create new order by removing and inserting at new position
    const reordered = [...siblings];
    const [removed] = reordered.splice(currentIndex, 1);
    if (removed) {
      reordered.splice(clampedIndex, 0, removed);
    }

    // Update all siblings with consecutive order values
    this.doc.transact(() => {
      reordered.forEach((sibling, index) => {
        const folderMap = this.folders.get(sibling.id);
        if (folderMap && folderMap.get('order') !== index) {
          folderMap.set('order', index);
        }
      });
    }, 'user');
  }

  /**
   * Get the current state as an update
   */
  encodeStateAsUpdate(): Uint8Array {
    return Y.encodeStateAsUpdate(this.doc);
  }

  /**
   * Apply an update from another instance
   * @param update Update bytes
   * @param origin Optional origin (e.g., 'load', 'external') to prevent re-persistence
   */
  applyUpdate(update: Uint8Array, origin?: UpdateOrigin): void {
    const countBefore = this.folders.size;
    Y.applyUpdate(this.doc, update, origin);
    const countAfter = this.folders.size;

    if (countAfter < countBefore) {
      console.error(
        `[CRDT-INTEGRITY] FolderTreeDoc entry count decreased: ${countBefore} → ${countAfter} (origin: ${String(origin)}). ` +
          `This indicates data loss — an incomplete state may have been applied.`
      );
    }
  }

  /** Current number of entries in the Y.Map (including soft-deleted) */
  getEntryCount(): number {
    return this.folders.size;
  }

  /** Highest entry count ever observed for this doc instance */
  getEntryCountHighWaterMark(): number {
    return this._entryCountHighWaterMark;
  }

  /** Returns true if current entry count is below the high-water mark */
  hasEntryCountViolation(): boolean {
    return this.folders.size < this._entryCountHighWaterMark;
  }

  /**
   * Load from existing state
   */
  static fromUpdate(sdId: string, update: Uint8Array): FolderTreeDoc {
    const treeDoc = new FolderTreeDoc(sdId);
    treeDoc.applyUpdate(update);
    return treeDoc;
  }

  /**
   * Destroy the document and free resources
   */
  destroy(): void {
    this.doc.destroy();
  }
}
