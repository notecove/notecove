/**
 * CRDT document for all smart folders in a Storage Directory
 *
 * Singleton per SD containing all smart folders and their item positions.
 * Stored at `{SD}/virtual-folders/`.
 */

import * as Y from 'yjs';
import type { EntityId } from '../types.js';
import type { UpdateOrigin } from './update-origin.js';
import type {
  SmartFolder,
  SmartFolderIcon,
  FilterConfig,
  SortConfig,
  CreateSmartFolderInput,
  UpdateSmartFolderInput,
} from '../types/smart-folder-types.js';
import { DEFAULT_FILTER_CONFIG, DEFAULT_SORT_CONFIG } from '../types/smart-folder-types.js';
import { generateBase32Id } from '../utils/id-generation.js';

/**
 * CRDT document for all smart folders in an SD
 */
export class SmartFolderDoc {
  readonly doc: Y.Doc;
  readonly smartFolders: Y.Map<Y.Map<unknown>>;
  private _entryCountHighWaterMark = 0;

  constructor(_sdId: EntityId, existingDoc?: Y.Doc) {
    this.doc = existingDoc ?? new Y.Doc();
    this.smartFolders = this.doc.getMap('smartFolders');
    this._observeEntryCount();
  }

  private _observeEntryCount(): void {
    this.smartFolders.observe(() => {
      const current = this.smartFolders.size;
      if (current > this._entryCountHighWaterMark) {
        this._entryCountHighWaterMark = current;
      }
    });
  }

  static create(sdId: EntityId): SmartFolderDoc {
    return new SmartFolderDoc(sdId);
  }

  static fromUpdate(sdId: EntityId, update: Uint8Array): SmartFolderDoc {
    const doc = new SmartFolderDoc(sdId);
    doc.applyUpdate(update);
    return doc;
  }

  hasFolders(): boolean {
    return this.smartFolders.size > 0;
  }

  // ============================================================================
  // SMART FOLDER CRUD
  // ============================================================================

  createFolder(input: CreateSmartFolderInput): SmartFolder {
    const folderId = generateBase32Id();
    const now = Date.now();
    const filter = input.filter ?? DEFAULT_FILTER_CONFIG;
    const sort = input.sort ?? DEFAULT_SORT_CONFIG;

    const nextOrder = this._getNextOrder();

    this.doc.transact(() => {
      const folderMap = new Y.Map<unknown>();
      folderMap.set('id', folderId);
      folderMap.set('name', input.name);
      folderMap.set('icon', input.icon);
      folderMap.set('filter', JSON.stringify(filter));
      folderMap.set('sort', JSON.stringify(sort));
      folderMap.set('sdId', input.sdId);
      folderMap.set('created', now);
      folderMap.set('modified', now);
      folderMap.set('deleted', false);
      folderMap.set('order', nextOrder);
      folderMap.set('itemPositions', new Y.Map<string>());

      this.smartFolders.set(folderId, folderMap);
    }, 'user');

    const created = this.getFolder(folderId);
    if (!created) {
      throw new Error(`Failed to get smart folder ${folderId} immediately after creating it`);
    }
    return created;
  }

  updateFolder(folderId: EntityId, updates: UpdateSmartFolderInput): void {
    const folderMap = this.smartFolders.get(folderId);
    if (!folderMap) {
      throw new Error(`Smart folder not found: ${folderId}`);
    }

    this.doc.transact(() => {
      if (updates.name !== undefined) {
        folderMap.set('name', updates.name);
      }
      if (updates.icon !== undefined) {
        folderMap.set('icon', updates.icon);
      }
      if (updates.filter !== undefined) {
        folderMap.set('filter', JSON.stringify(updates.filter));
      }
      if (updates.sort !== undefined) {
        folderMap.set('sort', JSON.stringify(updates.sort));
      }
      folderMap.set('modified', Date.now());
    }, 'user');
  }

  deleteFolder(folderId: EntityId): void {
    const folderMap = this.smartFolders.get(folderId);
    if (!folderMap) {
      throw new Error(`Smart folder not found: ${folderId}`);
    }

    this.doc.transact(() => {
      folderMap.set('deleted', true);
      folderMap.set('modified', Date.now());
    }, 'user');
  }

  getFolder(folderId: EntityId): SmartFolder | null {
    const folderMap = this.smartFolders.get(folderId);
    if (!folderMap) {
      return null;
    }
    return this.extractFolder(folderMap);
  }

  getAllFolders(): SmartFolder[] {
    const folders: SmartFolder[] = [];
    for (const [, folderMap] of this.smartFolders) {
      const folder = this.extractFolder(folderMap);
      if (folder) {
        folders.push(folder);
      }
    }
    return folders;
  }

  // ============================================================================
  // ITEM POSITIONS
  // ============================================================================

  updateItemPosition(folderId: EntityId, itemId: string, position: string): void {
    const folderMap = this.smartFolders.get(folderId);
    if (!folderMap) {
      throw new Error(`Smart folder not found: ${folderId}`);
    }

    this.doc.transact(() => {
      const positionsMap = folderMap.get('itemPositions') as Y.Map<string>;
      positionsMap.set(itemId, position);
    }, 'user');
  }

  removeItemPosition(folderId: EntityId, itemId: string): void {
    const folderMap = this.smartFolders.get(folderId);
    if (!folderMap) {
      throw new Error(`Smart folder not found: ${folderId}`);
    }

    this.doc.transact(() => {
      const positionsMap = folderMap.get('itemPositions') as Y.Map<string>;
      positionsMap.delete(itemId);
    }, 'user');
  }

  getItemPositions(folderId: EntityId): Record<string, string> {
    const folderMap = this.smartFolders.get(folderId);
    if (!folderMap) {
      throw new Error(`Smart folder not found: ${folderId}`);
    }

    const positionsMap = folderMap.get('itemPositions') as Y.Map<string>;
    const result: Record<string, string> = {};
    for (const [key, value] of positionsMap) {
      result[key] = value;
    }
    return result;
  }

  // ============================================================================
  // CHANGE LISTENER
  // ============================================================================

  onChange(listener: () => void): () => void {
    const handler = () => listener();
    this.smartFolders.observeDeep(handler);
    return () => this.smartFolders.unobserveDeep(handler);
  }

  // ============================================================================
  // SERIALIZATION
  // ============================================================================

  encodeStateAsUpdate(): Uint8Array {
    return Y.encodeStateAsUpdate(this.doc);
  }

  applyUpdate(update: Uint8Array, origin: UpdateOrigin = 'remote'): void {
    const countBefore = this.smartFolders.size;
    Y.applyUpdate(this.doc, update, origin);
    const countAfter = this.smartFolders.size;

    if (countAfter < countBefore) {
      console.error(
        `[CRDT-INTEGRITY] SmartFolderDoc entry count decreased: ${countBefore} → ${countAfter} (origin: ${String(origin)}). ` +
          `This indicates data loss — an incomplete state may have been applied.`
      );
    }
  }

  /** Current number of entries in the Y.Map (including soft-deleted) */
  getEntryCount(): number {
    return this.smartFolders.size;
  }

  /** Highest entry count ever observed for this doc instance */
  getEntryCountHighWaterMark(): number {
    return this._entryCountHighWaterMark;
  }

  /** Returns true if current entry count is below the high-water mark */
  hasEntryCountViolation(): boolean {
    return this.smartFolders.size < this._entryCountHighWaterMark;
  }

  destroy(): void {
    this.doc.destroy();
  }

  // ============================================================================
  // REORDERING
  // ============================================================================

  reorderSmartFolders(folderIds: string[]): void {
    this.doc.transact(() => {
      for (let i = 0; i < folderIds.length; i++) {
        const folderId = folderIds[i];
        if (!folderId) continue;
        const folderMap = this.smartFolders.get(folderId);
        if (!folderMap) continue;
        folderMap.set('order', i);
        folderMap.set('modified', Date.now());
      }
    }, 'user');
  }

  // ============================================================================
  // PRIVATE HELPERS
  // ============================================================================

  private _getNextOrder(): number {
    let maxOrder = -1;
    for (const [, folderMap] of this.smartFolders) {
      const order = (folderMap.get('order') as number | undefined) ?? 0;
      if (order > maxOrder) {
        maxOrder = order;
      }
    }
    return maxOrder + 1;
  }

  private extractFolder(folderMap: Y.Map<unknown>): SmartFolder | null {
    const id = folderMap.get('id') as string | undefined;
    if (!id) {
      return null;
    }

    const now = Date.now();
    const filterJson = folderMap.get('filter') as string | undefined;
    const sortJson = folderMap.get('sort') as string | undefined;

    return {
      id: id,
      name: (folderMap.get('name') as string) ?? '',
      icon: (folderMap.get('icon') as SmartFolderIcon) ?? 'folder',
      filter: filterJson
        ? { ...DEFAULT_FILTER_CONFIG, ...(JSON.parse(filterJson) as FilterConfig) }
        : DEFAULT_FILTER_CONFIG,
      sort: sortJson ? (JSON.parse(sortJson) as SortConfig) : DEFAULT_SORT_CONFIG,
      sdId: (folderMap.get('sdId') as EntityId) ?? '',
      created: (folderMap.get('created') as number) ?? now,
      modified: (folderMap.get('modified') as number) ?? now,
      deleted: (folderMap.get('deleted') as boolean) ?? false,
      order: (folderMap.get('order') as number | undefined) ?? 0,
    };
  }
}
