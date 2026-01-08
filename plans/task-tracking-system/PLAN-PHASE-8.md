# Phase 8: Virtual Folders - Detailed Plan

**Status:** 🟥 To Do
**Parent:** [PLAN.md](./PLAN.md)
**Depends on:** [Phase 3](./PLAN-PHASE-3.md)

---

## Overview

This phase implements virtual folders (saved search/filter/sort views):

- Virtual folder data model with CRDT storage
- Filter engine for notes and tasks
- Desktop UI for creating and managing virtual folders
- iOS support for virtual folders
- Integration with folder views

---

## 8.1: Virtual Folder Data Model

### 8.1.1: Define VirtualFolder Interface

File: `packages/shared/src/types/virtual-folder.ts`

```typescript
import { UUID } from './common';

/**
 * Virtual folder - a saved filter/sort configuration
 */
export interface VirtualFolder {
  id: UUID;
  name: string;
  icon: VirtualFolderIcon;
  filter: FilterConfig;
  sort: SortConfig;
  sdId: UUID;
  created: number;
  modified: number;
}

export type VirtualFolderIcon =
  | 'folder'
  | 'star'
  | 'flag'
  | 'clock'
  | 'archive'
  | 'inbox'
  | 'tag'
  | 'bookmark'
  | 'lightning'
  | 'filter';

/**
 * Filter configuration for virtual folders
 */
export interface FilterConfig {
  // What to include
  itemTypes: ('note' | 'task')[];

  // Folder scope (null = all folders)
  folderIds: UUID[] | null;
  includeSubfolders: boolean;

  // Task-specific filters (only apply when 'task' in itemTypes)
  task?: TaskFilterConfig;

  // Text search (null = no text filter)
  textSearch: string | null;

  // Date filters
  createdAfter: number | null;
  createdBefore: number | null;
  modifiedAfter: number | null;
  modifiedBefore: number | null;

  // Combine mode for multiple conditions
  combineMode: 'and' | 'or';
}

export interface TaskFilterConfig {
  // Project filter (null = all projects)
  projectIds: UUID[] | null;

  // State filter
  stateIds: string[] | null;
  isTerminal: boolean | null;

  // Type filter
  typeIds: string[] | null;

  // Priority filter
  minPriority: number | null;
  maxPriority: number | null;

  // Relationship filters
  hasParent: boolean | null;
  hasChildren: boolean | null;
  hasBlockers: boolean | null;
  hasUncompletedBlockers: boolean | null;

  // Colors
  colors: string[] | null;
}

/**
 * Sort configuration
 */
export interface SortConfig {
  field: SortField;
  direction: 'asc' | 'desc';
  secondaryField?: SortField;
  secondaryDirection?: 'asc' | 'desc';
}

export type SortField =
  | 'title'
  | 'created'
  | 'modified'
  | 'state'
  | 'priority'
  | 'type'
  | 'project';

/**
 * Default filter (shows everything)
 */
export const DEFAULT_FILTER: FilterConfig = {
  itemTypes: ['note', 'task'],
  folderIds: null,
  includeSubfolders: true,
  textSearch: null,
  createdAfter: null,
  createdBefore: null,
  modifiedAfter: null,
  modifiedBefore: null,
  combineMode: 'and',
};

/**
 * Default sort (modified descending)
 */
export const DEFAULT_SORT: SortConfig = {
  field: 'modified',
  direction: 'desc',
};
```

- [ ] 🟥 Define VirtualFolder interface
- [ ] 🟥 Define VirtualFolderIcon type
- [ ] 🟥 Define FilterConfig interface
- [ ] 🟥 Define TaskFilterConfig interface
- [ ] 🟥 Define SortConfig interface
- [ ] 🟥 Define SortField type
- [ ] 🟥 Export default configurations
- [ ] 🟥 Update plan docs

### 8.1.2: Create VirtualFolderDoc CRDT

File: `packages/shared/src/crdt/virtual-folder-doc.ts`

```typescript
import * as Y from 'yjs';
import { VirtualFolder, FilterConfig, SortConfig } from '../types/virtual-folder';
import { UUID, generateUUID } from '../types/common';

export class VirtualFolderDoc {
  private doc: Y.Doc;
  private foldersMap: Y.Map<Y.Map<any>>;

  constructor(doc?: Y.Doc) {
    this.doc = doc || new Y.Doc();
    this.foldersMap = this.doc.getMap('virtualFolders');
  }

  getDoc(): Y.Doc {
    return this.doc;
  }

  /**
   * Create a new virtual folder
   */
  createFolder(params: {
    name: string;
    icon?: VirtualFolderIcon;
    filter?: Partial<FilterConfig>;
    sort?: Partial<SortConfig>;
  }): UUID {
    const id = generateUUID();
    const now = Date.now();

    const folderData = new Y.Map();
    folderData.set('id', id);
    folderData.set('name', params.name);
    folderData.set('icon', params.icon || 'filter');
    folderData.set('filter', JSON.stringify({ ...DEFAULT_FILTER, ...params.filter }));
    folderData.set('sort', JSON.stringify({ ...DEFAULT_SORT, ...params.sort }));
    folderData.set('created', now);
    folderData.set('modified', now);

    this.foldersMap.set(id, folderData);
    return id;
  }

  /**
   * Update a virtual folder
   */
  updateFolder(
    id: UUID,
    updates: Partial<{
      name: string;
      icon: VirtualFolderIcon;
      filter: FilterConfig;
      sort: SortConfig;
    }>
  ): void {
    const folderData = this.foldersMap.get(id);
    if (!folderData) throw new Error(`Virtual folder not found: ${id}`);

    if (updates.name !== undefined) folderData.set('name', updates.name);
    if (updates.icon !== undefined) folderData.set('icon', updates.icon);
    if (updates.filter !== undefined) folderData.set('filter', JSON.stringify(updates.filter));
    if (updates.sort !== undefined) folderData.set('sort', JSON.stringify(updates.sort));
    folderData.set('modified', Date.now());
  }

  /**
   * Delete a virtual folder
   */
  deleteFolder(id: UUID): void {
    this.foldersMap.delete(id);
  }

  /**
   * Get a virtual folder by ID
   */
  getFolder(id: UUID): VirtualFolder | null {
    const folderData = this.foldersMap.get(id);
    if (!folderData) return null;
    return this.mapToFolder(folderData);
  }

  /**
   * Get all virtual folders
   */
  getAllFolders(): VirtualFolder[] {
    const folders: VirtualFolder[] = [];
    this.foldersMap.forEach((folderData) => {
      folders.push(this.mapToFolder(folderData));
    });
    return folders.sort((a, b) => a.name.localeCompare(b.name));
  }

  private mapToFolder(data: Y.Map<any>): VirtualFolder {
    return {
      id: data.get('id'),
      name: data.get('name'),
      icon: data.get('icon'),
      filter: JSON.parse(data.get('filter')),
      sort: JSON.parse(data.get('sort')),
      sdId: '', // Set by storage layer
      created: data.get('created'),
      modified: data.get('modified'),
    };
  }

  /**
   * Subscribe to changes
   */
  onChange(callback: () => void): () => void {
    const handler = () => callback();
    this.foldersMap.observeDeep(handler);
    return () => this.foldersMap.unobserveDeep(handler);
  }
}
```

- [ ] 🟥 Create VirtualFolderDoc class
- [ ] 🟥 Implement createFolder
- [ ] 🟥 Implement updateFolder
- [ ] 🟥 Implement deleteFolder
- [ ] 🟥 Implement getFolder/getAllFolders
- [ ] 🟥 Implement change subscription
- [ ] 🟥 Update plan docs

### 8.1.3: Define SD Structure

Virtual folders are stored per storage directory:

```
{SD}/
  virtual-folders/
    folders.yjs     # VirtualFolderDoc CRDT state
```

- [ ] 🟥 Document SD structure
- [ ] 🟥 Add to SD types
- [ ] 🟥 Update plan docs

### 8.1.4: Write Tests

File: `packages/shared/src/crdt/__tests__/virtual-folder-doc.test.ts`

```typescript
import { VirtualFolderDoc } from '../virtual-folder-doc';

describe('VirtualFolderDoc', () => {
  let doc: VirtualFolderDoc;

  beforeEach(() => {
    doc = new VirtualFolderDoc();
  });

  describe('createFolder', () => {
    it('creates folder with default filter/sort', () => {
      const id = doc.createFolder({ name: 'My Filter' });
      const folder = doc.getFolder(id);

      expect(folder).not.toBeNull();
      expect(folder!.name).toBe('My Filter');
      expect(folder!.filter.itemTypes).toEqual(['note', 'task']);
      expect(folder!.sort.field).toBe('modified');
    });

    it('creates folder with custom filter', () => {
      const id = doc.createFolder({
        name: 'Tasks Only',
        filter: {
          itemTypes: ['task'],
          task: { isTerminal: false },
        },
      });
      const folder = doc.getFolder(id);

      expect(folder!.filter.itemTypes).toEqual(['task']);
      expect(folder!.filter.task?.isTerminal).toBe(false);
    });
  });

  describe('updateFolder', () => {
    it('updates folder name', () => {
      const id = doc.createFolder({ name: 'Old Name' });
      doc.updateFolder(id, { name: 'New Name' });

      const folder = doc.getFolder(id);
      expect(folder!.name).toBe('New Name');
    });

    it('updates filter configuration', () => {
      const id = doc.createFolder({ name: 'Test' });
      doc.updateFolder(id, {
        filter: {
          ...doc.getFolder(id)!.filter,
          itemTypes: ['note'],
        },
      });

      const folder = doc.getFolder(id);
      expect(folder!.filter.itemTypes).toEqual(['note']);
    });
  });

  describe('deleteFolder', () => {
    it('removes folder', () => {
      const id = doc.createFolder({ name: 'Test' });
      doc.deleteFolder(id);

      expect(doc.getFolder(id)).toBeNull();
    });
  });

  describe('getAllFolders', () => {
    it('returns folders sorted by name', () => {
      doc.createFolder({ name: 'Charlie' });
      doc.createFolder({ name: 'Alpha' });
      doc.createFolder({ name: 'Bravo' });

      const folders = doc.getAllFolders();
      expect(folders.map((f) => f.name)).toEqual(['Alpha', 'Bravo', 'Charlie']);
    });
  });
});
```

- [ ] 🟥 Write test for createFolder
- [ ] 🟥 Write test for updateFolder
- [ ] 🟥 Write test for deleteFolder
- [ ] 🟥 Write test for getAllFolders
- [ ] 🟥 Update plan docs

---

## 8.2: Filter Engine

### 8.2.1: Create Filter Evaluator

File: `packages/shared/src/filters/filter-evaluator.ts`

```typescript
import { FilterConfig, TaskFilterConfig } from '../types/virtual-folder';
import { Note } from '../types/note';
import { Task } from '../types/task';

export type FilterableItem = Note | Task;

export interface FilterContext {
  // Folder hierarchy for subfolder matching
  folderHierarchy: Map<string, string[]>; // folderId -> ancestorIds

  // For text search
  getItemText: (item: FilterableItem) => string;
}

/**
 * Evaluate whether an item matches a filter configuration
 */
export function evaluateFilter(
  item: FilterableItem,
  filter: FilterConfig,
  context: FilterContext
): boolean {
  const conditions: boolean[] = [];

  // Item type filter
  const itemType = isTask(item) ? 'task' : 'note';
  if (!filter.itemTypes.includes(itemType)) {
    return false;
  }

  // Folder filter
  if (filter.folderIds !== null) {
    const inFolder = filter.includeSubfolders
      ? isInFolderOrSubfolder(item.folderId, filter.folderIds, context.folderHierarchy)
      : filter.folderIds.includes(item.folderId);
    conditions.push(inFolder);
  }

  // Text search
  if (filter.textSearch !== null) {
    const text = context.getItemText(item).toLowerCase();
    const searchTerms = filter.textSearch.toLowerCase().split(/\s+/);
    const matches = searchTerms.every((term) => text.includes(term));
    conditions.push(matches);
  }

  // Date filters
  if (filter.createdAfter !== null) {
    conditions.push(item.created >= filter.createdAfter);
  }
  if (filter.createdBefore !== null) {
    conditions.push(item.created <= filter.createdBefore);
  }
  if (filter.modifiedAfter !== null) {
    conditions.push(item.modified >= filter.modifiedAfter);
  }
  if (filter.modifiedBefore !== null) {
    conditions.push(item.modified <= filter.modifiedBefore);
  }

  // Task-specific filters
  if (isTask(item) && filter.task) {
    conditions.push(evaluateTaskFilter(item, filter.task));
  }

  // Combine conditions
  if (conditions.length === 0) return true;
  return filter.combineMode === 'and' ? conditions.every((c) => c) : conditions.some((c) => c);
}

function evaluateTaskFilter(task: Task, filter: TaskFilterConfig): boolean {
  const conditions: boolean[] = [];

  // Project filter
  if (filter.projectIds !== null) {
    conditions.push(filter.projectIds.includes(task.projectId));
  }

  // State filter
  if (filter.stateIds !== null) {
    conditions.push(filter.stateIds.includes(task.stateId));
  }
  if (filter.isTerminal !== null) {
    conditions.push(task.isTerminal === filter.isTerminal);
  }

  // Type filter
  if (filter.typeIds !== null) {
    conditions.push(task.typeId !== null && filter.typeIds.includes(task.typeId));
  }

  // Priority filter
  if (filter.minPriority !== null) {
    conditions.push(task.priority >= filter.minPriority);
  }
  if (filter.maxPriority !== null) {
    conditions.push(task.priority <= filter.maxPriority);
  }

  // Relationship filters
  if (filter.hasParent !== null) {
    conditions.push((task.parentTaskId !== null) === filter.hasParent);
  }
  if (filter.hasChildren !== null) {
    conditions.push(task.childCount > 0 === filter.hasChildren);
  }
  if (filter.hasBlockers !== null) {
    conditions.push(task.blockerCount > 0 === filter.hasBlockers);
  }
  if (filter.hasUncompletedBlockers !== null) {
    conditions.push(task.hasUncompletedBlockers === filter.hasUncompletedBlockers);
  }

  // Color filter
  if (filter.colors !== null) {
    conditions.push(task.color !== null && filter.colors.includes(task.color));
  }

  return conditions.length === 0 || conditions.every((c) => c);
}

function isInFolderOrSubfolder(
  folderId: string,
  targetFolderIds: string[],
  hierarchy: Map<string, string[]>
): boolean {
  if (targetFolderIds.includes(folderId)) return true;

  const ancestors = hierarchy.get(folderId) || [];
  return ancestors.some((a) => targetFolderIds.includes(a));
}

function isTask(item: FilterableItem): item is Task {
  return 'isTask' in item && item.isTask === true;
}
```

- [ ] 🟥 Create evaluateFilter function
- [ ] 🟥 Implement item type filtering
- [ ] 🟥 Implement folder scope filtering (with subfolders)
- [ ] 🟥 Implement text search
- [ ] 🟥 Implement date filters
- [ ] 🟥 Implement task-specific filters
- [ ] 🟥 Implement AND/OR combination
- [ ] 🟥 Update plan docs

### 8.2.2: Create Sort Evaluator

File: `packages/shared/src/filters/sort-evaluator.ts`

```typescript
import { SortConfig, SortField } from '../types/virtual-folder';
import { FilterableItem } from './filter-evaluator';

/**
 * Sort items according to sort configuration
 */
export function sortItems<T extends FilterableItem>(items: T[], sort: SortConfig): T[] {
  return [...items].sort((a, b) => {
    const primary = compareByField(a, b, sort.field, sort.direction);
    if (primary !== 0) return primary;

    if (sort.secondaryField) {
      return compareByField(a, b, sort.secondaryField, sort.secondaryDirection || 'asc');
    }

    return 0;
  });
}

function compareByField(
  a: FilterableItem,
  b: FilterableItem,
  field: SortField,
  direction: 'asc' | 'desc'
): number {
  let result: number;

  switch (field) {
    case 'title':
      result = a.title.localeCompare(b.title);
      break;

    case 'created':
      result = a.created - b.created;
      break;

    case 'modified':
      result = a.modified - b.modified;
      break;

    case 'state':
      result = getTaskState(a).localeCompare(getTaskState(b));
      break;

    case 'priority':
      result = getTaskPriority(b) - getTaskPriority(a); // Higher priority first
      break;

    case 'type':
      result = getTaskType(a).localeCompare(getTaskType(b));
      break;

    case 'project':
      result = getTaskProject(a).localeCompare(getTaskProject(b));
      break;

    default:
      result = 0;
  }

  return direction === 'desc' ? -result : result;
}

function isTask(item: FilterableItem): item is Task {
  return 'isTask' in item && item.isTask === true;
}

function getTaskState(item: FilterableItem): string {
  return isTask(item) ? item.stateId : '\uffff'; // Tasks first
}

function getTaskPriority(item: FilterableItem): number {
  return isTask(item) ? item.priority : 0;
}

function getTaskType(item: FilterableItem): string {
  return isTask(item) ? item.typeId || '' : '\uffff';
}

function getTaskProject(item: FilterableItem): string {
  return isTask(item) ? item.projectId : '\uffff';
}
```

- [ ] 🟥 Create sortItems function
- [ ] 🟥 Implement all sort fields
- [ ] 🟥 Support secondary sort
- [ ] 🟥 Handle direction (asc/desc)
- [ ] 🟥 Update plan docs

### 8.2.3: Write Filter Tests

File: `packages/shared/src/filters/__tests__/filter-evaluator.test.ts`

```typescript
import { evaluateFilter } from '../filter-evaluator';
import { FilterConfig, DEFAULT_FILTER } from '../../types/virtual-folder';

describe('evaluateFilter', () => {
  const mockContext = {
    folderHierarchy: new Map([
      ['folder-2', ['folder-1']],
      ['folder-3', ['folder-2', 'folder-1']],
    ]),
    getItemText: (item: any) => item.title + ' ' + (item.description || ''),
  };

  describe('itemTypes filter', () => {
    it('filters by note type', () => {
      const filter: FilterConfig = {
        ...DEFAULT_FILTER,
        itemTypes: ['note'],
      };

      const note = { title: 'Note', folderId: 'f1', created: 1, modified: 1 };
      const task = {
        title: 'Task',
        isTask: true,
        folderId: 'f1',
        created: 1,
        modified: 1,
        projectId: 'p1',
        stateId: 's1',
      };

      expect(evaluateFilter(note, filter, mockContext)).toBe(true);
      expect(evaluateFilter(task, filter, mockContext)).toBe(false);
    });

    it('filters by task type', () => {
      const filter: FilterConfig = {
        ...DEFAULT_FILTER,
        itemTypes: ['task'],
      };

      const note = { title: 'Note', folderId: 'f1', created: 1, modified: 1 };
      const task = {
        title: 'Task',
        isTask: true,
        folderId: 'f1',
        created: 1,
        modified: 1,
        projectId: 'p1',
        stateId: 's1',
      };

      expect(evaluateFilter(note, filter, mockContext)).toBe(false);
      expect(evaluateFilter(task, filter, mockContext)).toBe(true);
    });
  });

  describe('folder filter', () => {
    it('filters by exact folder', () => {
      const filter: FilterConfig = {
        ...DEFAULT_FILTER,
        folderIds: ['folder-1'],
        includeSubfolders: false,
      };

      const inFolder = { title: 'In', folderId: 'folder-1', created: 1, modified: 1 };
      const notInFolder = { title: 'Out', folderId: 'folder-2', created: 1, modified: 1 };

      expect(evaluateFilter(inFolder, filter, mockContext)).toBe(true);
      expect(evaluateFilter(notInFolder, filter, mockContext)).toBe(false);
    });

    it('includes subfolders when enabled', () => {
      const filter: FilterConfig = {
        ...DEFAULT_FILTER,
        folderIds: ['folder-1'],
        includeSubfolders: true,
      };

      const inFolder = { title: 'In', folderId: 'folder-1', created: 1, modified: 1 };
      const inSubfolder = { title: 'Sub', folderId: 'folder-3', created: 1, modified: 1 };

      expect(evaluateFilter(inFolder, filter, mockContext)).toBe(true);
      expect(evaluateFilter(inSubfolder, filter, mockContext)).toBe(true);
    });
  });

  describe('text search', () => {
    it('matches text in title', () => {
      const filter: FilterConfig = {
        ...DEFAULT_FILTER,
        textSearch: 'important',
      };

      const matches = { title: 'Important meeting', folderId: 'f1', created: 1, modified: 1 };
      const noMatch = { title: 'Random note', folderId: 'f1', created: 1, modified: 1 };

      expect(evaluateFilter(matches, filter, mockContext)).toBe(true);
      expect(evaluateFilter(noMatch, filter, mockContext)).toBe(false);
    });

    it('is case insensitive', () => {
      const filter: FilterConfig = {
        ...DEFAULT_FILTER,
        textSearch: 'IMPORTANT',
      };

      const matches = { title: 'important meeting', folderId: 'f1', created: 1, modified: 1 };
      expect(evaluateFilter(matches, filter, mockContext)).toBe(true);
    });
  });

  describe('task-specific filters', () => {
    const baseTask = {
      title: 'Task',
      isTask: true,
      folderId: 'f1',
      created: 1,
      modified: 1,
      projectId: 'proj-1',
      stateId: 'doing',
      isTerminal: false,
      priority: 3,
      typeId: 'bug',
      parentTaskId: null,
      childCount: 0,
      blockerCount: 0,
      hasUncompletedBlockers: false,
      color: null,
    };

    it('filters by project', () => {
      const filter: FilterConfig = {
        ...DEFAULT_FILTER,
        itemTypes: ['task'],
        task: {
          projectIds: ['proj-1'],
          stateIds: null,
          isTerminal: null,
          typeIds: null,
          minPriority: null,
          maxPriority: null,
          hasParent: null,
          hasChildren: null,
          hasBlockers: null,
          hasUncompletedBlockers: null,
          colors: null,
        },
      };

      expect(evaluateFilter({ ...baseTask, projectId: 'proj-1' }, filter, mockContext)).toBe(true);
      expect(evaluateFilter({ ...baseTask, projectId: 'proj-2' }, filter, mockContext)).toBe(false);
    });

    it('filters by priority range', () => {
      const filter: FilterConfig = {
        ...DEFAULT_FILTER,
        itemTypes: ['task'],
        task: {
          projectIds: null,
          stateIds: null,
          isTerminal: null,
          typeIds: null,
          minPriority: 3,
          maxPriority: 5,
          hasParent: null,
          hasChildren: null,
          hasBlockers: null,
          hasUncompletedBlockers: null,
          colors: null,
        },
      };

      expect(evaluateFilter({ ...baseTask, priority: 2 }, filter, mockContext)).toBe(false);
      expect(evaluateFilter({ ...baseTask, priority: 3 }, filter, mockContext)).toBe(true);
      expect(evaluateFilter({ ...baseTask, priority: 4 }, filter, mockContext)).toBe(true);
    });

    it('filters by terminal state', () => {
      const filter: FilterConfig = {
        ...DEFAULT_FILTER,
        itemTypes: ['task'],
        task: {
          projectIds: null,
          stateIds: null,
          isTerminal: false,
          typeIds: null,
          minPriority: null,
          maxPriority: null,
          hasParent: null,
          hasChildren: null,
          hasBlockers: null,
          hasUncompletedBlockers: null,
          colors: null,
        },
      };

      expect(evaluateFilter({ ...baseTask, isTerminal: false }, filter, mockContext)).toBe(true);
      expect(evaluateFilter({ ...baseTask, isTerminal: true }, filter, mockContext)).toBe(false);
    });
  });
});
```

- [ ] 🟥 Write tests for item type filter
- [ ] 🟥 Write tests for folder filter
- [ ] 🟥 Write tests for text search
- [ ] 🟥 Write tests for date filters
- [ ] 🟥 Write tests for task-specific filters
- [ ] 🟥 Write tests for AND/OR combination
- [ ] 🟥 Update plan docs

---

## 8.3: Virtual Folder Repository

### 8.3.1: Create VirtualFolderRepository

File: `packages/shared/src/repositories/virtual-folder-repository.ts`

```typescript
import { VirtualFolder, FilterConfig, SortConfig } from '../types/virtual-folder';
import { VirtualFolderDoc } from '../crdt/virtual-folder-doc';
import { FilterableItem, evaluateFilter, FilterContext } from '../filters/filter-evaluator';
import { sortItems } from '../filters/sort-evaluator';
import { UUID } from '../types/common';

export interface VirtualFolderStorage {
  loadDoc(sdId: UUID): Promise<VirtualFolderDoc>;
  saveDoc(sdId: UUID, doc: VirtualFolderDoc): Promise<void>;
}

export class VirtualFolderRepository {
  private storage: VirtualFolderStorage;
  private docs: Map<UUID, VirtualFolderDoc> = new Map();

  constructor(storage: VirtualFolderStorage) {
    this.storage = storage;
  }

  /**
   * Load virtual folders for a storage directory
   */
  async loadForSD(sdId: UUID): Promise<void> {
    if (!this.docs.has(sdId)) {
      const doc = await this.storage.loadDoc(sdId);
      this.docs.set(sdId, doc);
    }
  }

  /**
   * Create a new virtual folder
   */
  async createVirtualFolder(params: {
    sdId: UUID;
    name: string;
    icon?: string;
    filter?: Partial<FilterConfig>;
    sort?: Partial<SortConfig>;
  }): Promise<VirtualFolder> {
    const doc = this.getDoc(params.sdId);
    const id = doc.createFolder({
      name: params.name,
      icon: params.icon as any,
      filter: params.filter,
      sort: params.sort,
    });

    await this.storage.saveDoc(params.sdId, doc);

    const folder = doc.getFolder(id)!;
    return { ...folder, sdId: params.sdId };
  }

  /**
   * Update a virtual folder
   */
  async updateVirtualFolder(
    sdId: UUID,
    folderId: UUID,
    updates: Partial<{
      name: string;
      icon: string;
      filter: FilterConfig;
      sort: SortConfig;
    }>
  ): Promise<VirtualFolder> {
    const doc = this.getDoc(sdId);
    doc.updateFolder(folderId, updates as any);
    await this.storage.saveDoc(sdId, doc);

    const folder = doc.getFolder(folderId)!;
    return { ...folder, sdId };
  }

  /**
   * Delete a virtual folder
   */
  async deleteVirtualFolder(sdId: UUID, folderId: UUID): Promise<void> {
    const doc = this.getDoc(sdId);
    doc.deleteFolder(folderId);
    await this.storage.saveDoc(sdId, doc);
  }

  /**
   * Get a virtual folder by ID
   */
  getVirtualFolder(sdId: UUID, folderId: UUID): VirtualFolder | null {
    const doc = this.docs.get(sdId);
    if (!doc) return null;
    const folder = doc.getFolder(folderId);
    return folder ? { ...folder, sdId } : null;
  }

  /**
   * Get all virtual folders for an SD
   */
  getVirtualFolders(sdId: UUID): VirtualFolder[] {
    const doc = this.docs.get(sdId);
    if (!doc) return [];
    return doc.getAllFolders().map((f) => ({ ...f, sdId }));
  }

  /**
   * Execute a virtual folder query
   */
  executeQuery<T extends FilterableItem>(
    virtualFolder: VirtualFolder,
    items: T[],
    context: FilterContext
  ): T[] {
    // Filter items
    const filtered = items.filter((item) => evaluateFilter(item, virtualFolder.filter, context));

    // Sort items
    return sortItems(filtered, virtualFolder.sort);
  }

  private getDoc(sdId: UUID): VirtualFolderDoc {
    const doc = this.docs.get(sdId);
    if (!doc) throw new Error(`SD not loaded: ${sdId}`);
    return doc;
  }
}
```

- [ ] 🟥 Create VirtualFolderRepository class
- [ ] 🟥 Implement loadForSD
- [ ] 🟥 Implement createVirtualFolder
- [ ] 🟥 Implement updateVirtualFolder
- [ ] 🟥 Implement deleteVirtualFolder
- [ ] 🟥 Implement getVirtualFolder/getVirtualFolders
- [ ] 🟥 Implement executeQuery
- [ ] 🟥 Update plan docs

### 8.3.2: Write Repository Tests

- [ ] 🟥 Write tests for CRUD operations
- [ ] 🟥 Write tests for query execution
- [ ] 🟥 Update plan docs

---

## 8.4: Desktop Virtual Folder UI

### 8.4.1: Sidebar Virtual Folders Section

File: `packages/desktop/src/renderer/components/VirtualFolderList.tsx`

```tsx
import React from 'react';
import { useVirtualFolders } from '../hooks/useVirtualFolders';
import { VirtualFolder } from '@notecove/shared';
import { IconFilter, IconPlus } from './icons';

interface Props {
  sdId: string;
  selectedId: string | null;
  onSelect: (folder: VirtualFolder) => void;
  onCreateClick: () => void;
}

export function VirtualFolderList({ sdId, selectedId, onSelect, onCreateClick }: Props) {
  const { virtualFolders, loading } = useVirtualFolders(sdId);

  if (loading) {
    return <div className="virtual-folders-loading">Loading...</div>;
  }

  return (
    <div className="virtual-folders">
      <div className="virtual-folders-header">
        <h3>Smart Folders</h3>
        <button className="btn-icon" onClick={onCreateClick} title="New Smart Folder">
          <IconPlus size={16} />
        </button>
      </div>

      <ul className="virtual-folder-list">
        {virtualFolders.map((folder) => (
          <li
            key={folder.id}
            className={`virtual-folder-item ${selectedId === folder.id ? 'selected' : ''}`}
            onClick={() => onSelect(folder)}
          >
            <VirtualFolderIcon icon={folder.icon} />
            <span className="virtual-folder-name">{folder.name}</span>
          </li>
        ))}

        {virtualFolders.length === 0 && (
          <li className="virtual-folder-empty">No smart folders yet</li>
        )}
      </ul>
    </div>
  );
}

function VirtualFolderIcon({ icon }: { icon: string }) {
  const iconMap: Record<string, typeof IconFilter> = {
    filter: IconFilter,
    // ... other icons
  };

  const Icon = iconMap[icon] || IconFilter;
  return <Icon size={16} className="virtual-folder-icon" />;
}
```

- [ ] 🟥 Create VirtualFolderList component
- [ ] 🟥 Show virtual folders in sidebar
- [ ] 🟥 Add create button
- [ ] 🟥 Update plan docs

### 8.4.2: Create/Edit Virtual Folder Dialog

File: `packages/desktop/src/renderer/components/VirtualFolderDialog.tsx`

```tsx
import React, { useState } from 'react';
import {
  VirtualFolder,
  FilterConfig,
  SortConfig,
  VirtualFolderIcon,
  DEFAULT_FILTER,
  DEFAULT_SORT,
} from '@notecove/shared';
import { FilterBuilder } from './FilterBuilder';
import { SortBuilder } from './SortBuilder';
import { IconPicker } from './IconPicker';

interface Props {
  folder?: VirtualFolder;
  onSave: (data: {
    name: string;
    icon: VirtualFolderIcon;
    filter: FilterConfig;
    sort: SortConfig;
  }) => void;
  onCancel: () => void;
}

export function VirtualFolderDialog({ folder, onSave, onCancel }: Props) {
  const [name, setName] = useState(folder?.name || '');
  const [icon, setIcon] = useState<VirtualFolderIcon>(folder?.icon || 'filter');
  const [filter, setFilter] = useState<FilterConfig>(folder?.filter || DEFAULT_FILTER);
  const [sort, setSort] = useState<SortConfig>(folder?.sort || DEFAULT_SORT);
  const [activeTab, setActiveTab] = useState<'filter' | 'sort'>('filter');

  const handleSave = () => {
    if (!name.trim()) return;
    onSave({ name: name.trim(), icon, filter, sort });
  };

  return (
    <div className="dialog virtual-folder-dialog">
      <div className="dialog-header">
        <h2>{folder ? 'Edit Smart Folder' : 'New Smart Folder'}</h2>
      </div>

      <div className="dialog-content">
        {/* Name and icon */}
        <div className="form-row">
          <label>Name</label>
          <div className="name-input-row">
            <IconPicker value={icon} onChange={setIcon} />
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Smart folder name"
              autoFocus
            />
          </div>
        </div>

        {/* Tabs */}
        <div className="tabs">
          <button
            className={`tab ${activeTab === 'filter' ? 'active' : ''}`}
            onClick={() => setActiveTab('filter')}
          >
            Filter
          </button>
          <button
            className={`tab ${activeTab === 'sort' ? 'active' : ''}`}
            onClick={() => setActiveTab('sort')}
          >
            Sort
          </button>
        </div>

        {/* Tab content */}
        {activeTab === 'filter' && <FilterBuilder value={filter} onChange={setFilter} />}
        {activeTab === 'sort' && <SortBuilder value={sort} onChange={setSort} />}
      </div>

      <div className="dialog-footer">
        <button className="btn btn-secondary" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn btn-primary" onClick={handleSave} disabled={!name.trim()}>
          {folder ? 'Save' : 'Create'}
        </button>
      </div>
    </div>
  );
}
```

- [ ] 🟥 Create VirtualFolderDialog component
- [ ] 🟥 Name and icon input
- [ ] 🟥 Filter tab
- [ ] 🟥 Sort tab
- [ ] 🟥 Save/cancel handling
- [ ] 🟥 Update plan docs

### 8.4.3: Filter Builder Component

File: `packages/desktop/src/renderer/components/FilterBuilder.tsx`

```tsx
import React from 'react';
import { FilterConfig, TaskFilterConfig } from '@notecove/shared';
import { useFolders } from '../hooks/useFolders';
import { useProjects } from '../hooks/useProjects';

interface Props {
  value: FilterConfig;
  onChange: (filter: FilterConfig) => void;
}

export function FilterBuilder({ value, onChange }: Props) {
  const { folders } = useFolders();
  const { projects } = useProjects();

  const updateFilter = (updates: Partial<FilterConfig>) => {
    onChange({ ...value, ...updates });
  };

  const updateTaskFilter = (updates: Partial<TaskFilterConfig>) => {
    onChange({
      ...value,
      task: { ...value.task, ...updates } as TaskFilterConfig,
    });
  };

  return (
    <div className="filter-builder">
      {/* Item types */}
      <div className="filter-section">
        <label>Include</label>
        <div className="checkbox-group">
          <label>
            <input
              type="checkbox"
              checked={value.itemTypes.includes('note')}
              onChange={(e) => {
                const types = e.target.checked
                  ? [...value.itemTypes, 'note']
                  : value.itemTypes.filter((t) => t !== 'note');
                updateFilter({ itemTypes: types as any });
              }}
            />
            Notes
          </label>
          <label>
            <input
              type="checkbox"
              checked={value.itemTypes.includes('task')}
              onChange={(e) => {
                const types = e.target.checked
                  ? [...value.itemTypes, 'task']
                  : value.itemTypes.filter((t) => t !== 'task');
                updateFilter({ itemTypes: types as any });
              }}
            />
            Tasks
          </label>
        </div>
      </div>

      {/* Folder scope */}
      <div className="filter-section">
        <label>Folder</label>
        <select
          value={value.folderIds ? 'specific' : 'all'}
          onChange={(e) => {
            updateFilter({
              folderIds: e.target.value === 'all' ? null : [],
            });
          }}
        >
          <option value="all">All folders</option>
          <option value="specific">Specific folders...</option>
        </select>

        {value.folderIds !== null && (
          <>
            <FolderMultiSelect
              folders={folders}
              selected={value.folderIds}
              onChange={(ids) => updateFilter({ folderIds: ids })}
            />
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={value.includeSubfolders}
                onChange={(e) => updateFilter({ includeSubfolders: e.target.checked })}
              />
              Include subfolders
            </label>
          </>
        )}
      </div>

      {/* Text search */}
      <div className="filter-section">
        <label>Text contains</label>
        <input
          type="text"
          value={value.textSearch || ''}
          onChange={(e) => updateFilter({ textSearch: e.target.value || null })}
          placeholder="Search terms..."
        />
      </div>

      {/* Task-specific filters */}
      {value.itemTypes.includes('task') && (
        <div className="filter-section task-filters">
          <h4>Task Filters</h4>

          {/* Project */}
          <div className="filter-row">
            <label>Project</label>
            <select
              value={value.task?.projectIds ? 'specific' : 'all'}
              onChange={(e) => {
                updateTaskFilter({
                  projectIds: e.target.value === 'all' ? null : [],
                });
              }}
            >
              <option value="all">All projects</option>
              <option value="specific">Specific projects...</option>
            </select>
            {value.task?.projectIds !== null && (
              <ProjectMultiSelect
                projects={projects}
                selected={value.task?.projectIds || []}
                onChange={(ids) => updateTaskFilter({ projectIds: ids })}
              />
            )}
          </div>

          {/* Terminal state */}
          <div className="filter-row">
            <label>Status</label>
            <select
              value={
                value.task?.isTerminal === null
                  ? 'all'
                  : value.task?.isTerminal
                    ? 'completed'
                    : 'active'
              }
              onChange={(e) => {
                const val = e.target.value;
                updateTaskFilter({
                  isTerminal: val === 'all' ? null : val === 'completed',
                });
              }}
            >
              <option value="all">All</option>
              <option value="active">Active (not completed)</option>
              <option value="completed">Completed</option>
            </select>
          </div>

          {/* Priority */}
          <div className="filter-row">
            <label>Priority</label>
            <div className="range-inputs">
              <select
                value={value.task?.minPriority ?? ''}
                onChange={(e) => {
                  const val = e.target.value;
                  updateTaskFilter({ minPriority: val ? parseInt(val) : null });
                }}
              >
                <option value="">Any</option>
                {[1, 2, 3, 4, 5].map((p) => (
                  <option key={p} value={p}>
                    At least {p}
                  </option>
                ))}
              </select>
              <span>to</span>
              <select
                value={value.task?.maxPriority ?? ''}
                onChange={(e) => {
                  const val = e.target.value;
                  updateTaskFilter({ maxPriority: val ? parseInt(val) : null });
                }}
              >
                <option value="">Any</option>
                {[1, 2, 3, 4, 5].map((p) => (
                  <option key={p} value={p}>
                    At most {p}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Blockers */}
          <div className="filter-row">
            <label>Blockers</label>
            <select
              value={
                value.task?.hasUncompletedBlockers === null
                  ? 'all'
                  : value.task?.hasUncompletedBlockers
                    ? 'blocked'
                    : 'unblocked'
              }
              onChange={(e) => {
                const val = e.target.value;
                updateTaskFilter({
                  hasUncompletedBlockers: val === 'all' ? null : val === 'blocked',
                });
              }}
            >
              <option value="all">Any</option>
              <option value="unblocked">Not blocked</option>
              <option value="blocked">Has blockers</option>
            </select>
          </div>
        </div>
      )}

      {/* Combine mode */}
      <div className="filter-section">
        <label>Match</label>
        <select
          value={value.combineMode}
          onChange={(e) => updateFilter({ combineMode: e.target.value as any })}
        >
          <option value="and">All conditions (AND)</option>
          <option value="or">Any condition (OR)</option>
        </select>
      </div>
    </div>
  );
}
```

- [ ] 🟥 Create FilterBuilder component
- [ ] 🟥 Item type checkboxes
- [ ] 🟥 Folder scope selector
- [ ] 🟥 Text search input
- [ ] 🟥 Task-specific filters
- [ ] 🟥 AND/OR mode selector
- [ ] 🟥 Update plan docs

### 8.4.4: Sort Builder Component

File: `packages/desktop/src/renderer/components/SortBuilder.tsx`

```tsx
import React from 'react';
import { SortConfig, SortField } from '@notecove/shared';

interface Props {
  value: SortConfig;
  onChange: (sort: SortConfig) => void;
}

const SORT_FIELDS: { value: SortField; label: string }[] = [
  { value: 'modified', label: 'Modified date' },
  { value: 'created', label: 'Created date' },
  { value: 'title', label: 'Title' },
  { value: 'priority', label: 'Priority' },
  { value: 'state', label: 'State' },
  { value: 'type', label: 'Type' },
  { value: 'project', label: 'Project' },
];

export function SortBuilder({ value, onChange }: Props) {
  return (
    <div className="sort-builder">
      {/* Primary sort */}
      <div className="sort-row">
        <label>Sort by</label>
        <select
          value={value.field}
          onChange={(e) => onChange({ ...value, field: e.target.value as SortField })}
        >
          {SORT_FIELDS.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
        <select
          value={value.direction}
          onChange={(e) => onChange({ ...value, direction: e.target.value as any })}
        >
          <option value="asc">Ascending</option>
          <option value="desc">Descending</option>
        </select>
      </div>

      {/* Secondary sort */}
      <div className="sort-row">
        <label>Then by</label>
        <select
          value={value.secondaryField || ''}
          onChange={(e) => {
            const field = e.target.value as SortField | '';
            onChange({
              ...value,
              secondaryField: field || undefined,
              secondaryDirection: field ? value.secondaryDirection || 'asc' : undefined,
            });
          }}
        >
          <option value="">None</option>
          {SORT_FIELDS.filter((f) => f.value !== value.field).map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
        {value.secondaryField && (
          <select
            value={value.secondaryDirection || 'asc'}
            onChange={(e) => onChange({ ...value, secondaryDirection: e.target.value as any })}
          >
            <option value="asc">Ascending</option>
            <option value="desc">Descending</option>
          </select>
        )}
      </div>
    </div>
  );
}
```

- [ ] 🟥 Create SortBuilder component
- [ ] 🟥 Primary sort field/direction
- [ ] 🟥 Secondary sort field/direction
- [ ] 🟥 Update plan docs

### 8.4.5: Write Playwright E2E Tests

File: `packages/desktop/e2e/virtual-folders.spec.ts`

```typescript
import { test, expect } from '@playwright/test';
import { TestHelper } from './helpers';

test.describe('Virtual Folders', () => {
  let helper: TestHelper;

  test.beforeEach(async ({ page }) => {
    helper = new TestHelper(page);
    await helper.launch();
  });

  test('can create a virtual folder', async ({ page }) => {
    // Click create button
    await page.click('[data-testid="create-virtual-folder"]');

    // Fill in name
    await page.fill('[data-testid="virtual-folder-name"]', 'High Priority Tasks');

    // Configure filter
    await page.click('[data-testid="filter-tab"]');
    await page.uncheck('[data-testid="include-notes"]');
    await page.selectOption('[data-testid="min-priority"]', '4');

    // Save
    await page.click('[data-testid="save-virtual-folder"]');

    // Verify appears in sidebar
    await expect(
      page.locator('.virtual-folder-item:has-text("High Priority Tasks")')
    ).toBeVisible();
  });

  test('virtual folder shows filtered results', async ({ page }) => {
    // Create test data
    await helper.createTask({ title: 'High priority', priority: 5 });
    await helper.createTask({ title: 'Low priority', priority: 1 });

    // Create virtual folder for high priority
    await helper.createVirtualFolder({
      name: 'High Priority',
      filter: { itemTypes: ['task'], task: { minPriority: 4 } },
    });

    // Select virtual folder
    await page.click('.virtual-folder-item:has-text("High Priority")');

    // Verify only high priority task shown
    await expect(page.locator('.task-card:has-text("High priority")')).toBeVisible();
    await expect(page.locator('.task-card:has-text("Low priority")')).not.toBeVisible();
  });

  test('can edit a virtual folder', async ({ page }) => {
    await helper.createVirtualFolder({ name: 'Old Name' });

    // Right-click to edit
    await page.click('.virtual-folder-item:has-text("Old Name")', { button: 'right' });
    await page.click('[data-testid="edit-virtual-folder"]');

    // Change name
    await page.fill('[data-testid="virtual-folder-name"]', 'New Name');
    await page.click('[data-testid="save-virtual-folder"]');

    // Verify updated
    await expect(page.locator('.virtual-folder-item:has-text("New Name")')).toBeVisible();
  });

  test('can delete a virtual folder', async ({ page }) => {
    await helper.createVirtualFolder({ name: 'To Delete' });

    // Right-click to delete
    await page.click('.virtual-folder-item:has-text("To Delete")', { button: 'right' });
    await page.click('[data-testid="delete-virtual-folder"]');

    // Confirm
    await page.click('[data-testid="confirm-delete"]');

    // Verify removed
    await expect(page.locator('.virtual-folder-item:has-text("To Delete")')).not.toBeVisible();
  });
});
```

- [ ] 🟥 Write test for creating virtual folder
- [ ] 🟥 Write test for filtered results
- [ ] 🟥 Write test for editing virtual folder
- [ ] 🟥 Write test for deleting virtual folder
- [ ] 🟥 Update plan docs

---

## 8.5: Folder View Sorting/Filtering

### 8.5.1: Add Sort/Filter Dropdowns

Update the folder view to include inline sort/filter controls:

File: `packages/desktop/src/renderer/components/FolderViewHeader.tsx`

```tsx
import React from 'react';
import { SortField } from '@notecove/shared';

interface Props {
  currentSort: { field: SortField; direction: 'asc' | 'desc' };
  onSortChange: (field: SortField, direction: 'asc' | 'desc') => void;
  currentFilter: 'all' | 'notes' | 'tasks';
  onFilterChange: (filter: 'all' | 'notes' | 'tasks') => void;
}

export function FolderViewHeader({
  currentSort,
  onSortChange,
  currentFilter,
  onFilterChange,
}: Props) {
  return (
    <div className="folder-view-header">
      {/* Filter dropdown */}
      <div className="filter-dropdown">
        <select value={currentFilter} onChange={(e) => onFilterChange(e.target.value as any)}>
          <option value="all">All items</option>
          <option value="notes">Notes only</option>
          <option value="tasks">Tasks only</option>
        </select>
      </div>

      {/* Sort dropdown */}
      <div className="sort-dropdown">
        <select
          value={`${currentSort.field}-${currentSort.direction}`}
          onChange={(e) => {
            const [field, direction] = e.target.value.split('-') as [SortField, 'asc' | 'desc'];
            onSortChange(field, direction);
          }}
        >
          <option value="modified-desc">Modified (newest)</option>
          <option value="modified-asc">Modified (oldest)</option>
          <option value="created-desc">Created (newest)</option>
          <option value="created-asc">Created (oldest)</option>
          <option value="title-asc">Title (A-Z)</option>
          <option value="title-desc">Title (Z-A)</option>
          <option value="priority-desc">Priority (high first)</option>
          <option value="priority-asc">Priority (low first)</option>
        </select>
      </div>
    </div>
  );
}
```

- [ ] 🟥 Add filter dropdown to folder view
- [ ] 🟥 Add sort dropdown to folder view
- [ ] 🟥 Persist per-folder preferences
- [ ] 🟥 Update plan docs

### 8.5.2: Remember Preferences

Store sort/filter preferences per folder:

```typescript
// In FolderPreferences storage
interface FolderPreference {
  folderId: string;
  sort: { field: SortField; direction: 'asc' | 'desc' };
  filter: 'all' | 'notes' | 'tasks';
}
```

- [ ] 🟥 Store preferences in local storage
- [ ] 🟥 Load preferences on folder open
- [ ] 🟥 Apply preferences to view
- [ ] 🟥 Update plan docs

### 8.5.3: Write Playwright E2E Tests

- [ ] 🟥 Write test for filter switching
- [ ] 🟥 Write test for sort changing
- [ ] 🟥 Write test for preference persistence
- [ ] 🟥 Update plan docs

---

## 8.6: iOS Virtual Folders

### 8.6.1: Bridge Extensions

Add virtual folder methods to iOS bridge:

```swift
// Add to NoteEditorBridge

// MARK: - Virtual Folders

func getVirtualFolders(sdId: String, completion: @escaping (Result<[VirtualFolder], Error>) -> Void) {
    evaluateJSAsync("window.bridge.getVirtualFolders('\(sdId)')") { result in
        switch result {
        case .success(let data):
            completion(.success(VirtualFolder.arrayFrom(json: data)))
        case .failure(let error):
            completion(.failure(error))
        }
    }
}

func createVirtualFolder(_ params: CreateVirtualFolderParams, completion: @escaping (Result<VirtualFolder, Error>) -> Void) {
    let json = params.toJSON()
    evaluateJSAsync("window.bridge.createVirtualFolder(\(json))") { result in
        switch result {
        case .success(let data):
            completion(.success(VirtualFolder.from(json: data)))
        case .failure(let error):
            completion(.failure(error))
        }
    }
}

func executeVirtualFolderQuery(_ folderId: String, completion: @escaping (Result<[FolderItem], Error>) -> Void) {
    evaluateJSAsync("window.bridge.executeVirtualFolderQuery('\(folderId)')") { result in
        switch result {
        case .success(let data):
            completion(.success(FolderItem.arrayFrom(json: data)))
        case .failure(let error):
            completion(.failure(error))
        }
    }
}
```

- [ ] 🟥 Add getVirtualFolders method
- [ ] 🟥 Add createVirtualFolder method
- [ ] 🟥 Add executeVirtualFolderQuery method
- [ ] 🟥 Update plan docs

### 8.6.2: Swift Models

File: `packages/ios/NoteCove/Models/VirtualFolder.swift`

```swift
struct VirtualFolder: Identifiable, Codable {
    let id: String
    let name: String
    let icon: String
    let filter: FilterConfig
    let sort: SortConfig
    let sdId: String
    let created: Date
    let modified: Date

    static func from(json: Any) -> VirtualFolder {
        // Parse JSON
    }

    static func arrayFrom(json: Any) -> [VirtualFolder] {
        // Parse array
    }
}

struct FilterConfig: Codable {
    let itemTypes: [String]
    let folderIds: [String]?
    let includeSubfolders: Bool
    let textSearch: String?
    // ... other fields
}

struct SortConfig: Codable {
    let field: String
    let direction: String
    let secondaryField: String?
    let secondaryDirection: String?
}
```

- [ ] 🟥 Define VirtualFolder struct
- [ ] 🟥 Define FilterConfig struct
- [ ] 🟥 Define SortConfig struct
- [ ] 🟥 Update plan docs

### 8.6.3: Virtual Folder List View

File: `packages/ios/NoteCove/Views/VirtualFolderListView.swift`

```swift
struct VirtualFolderListView: View {
    @StateObject private var viewModel = VirtualFolderListViewModel()
    @State private var showCreateSheet = false

    var body: some View {
        List {
            ForEach(viewModel.virtualFolders) { folder in
                NavigationLink(value: folder) {
                    VirtualFolderRow(folder: folder)
                }
            }
            .onDelete(perform: viewModel.delete)
        }
        .navigationTitle("Smart Folders")
        .toolbar {
            ToolbarItem(placement: .navigationBarTrailing) {
                Button {
                    showCreateSheet = true
                } label: {
                    Image(systemName: "plus")
                }
            }
        }
        .sheet(isPresented: $showCreateSheet) {
            VirtualFolderEditorView { folder in
                viewModel.create(folder)
            }
        }
        .navigationDestination(for: VirtualFolder.self) { folder in
            VirtualFolderResultsView(folder: folder)
        }
    }
}

struct VirtualFolderRow: View {
    let folder: VirtualFolder

    var body: some View {
        HStack {
            Image(systemName: iconName(for: folder.icon))
                .foregroundColor(.accentColor)
            Text(folder.name)
        }
    }
}
```

- [ ] 🟥 Create VirtualFolderListView
- [ ] 🟥 Create VirtualFolderRow
- [ ] 🟥 Navigation to results view
- [ ] 🟥 Update plan docs

### 8.6.4: Virtual Folder Editor

File: `packages/ios/NoteCove/Views/VirtualFolderEditorView.swift`

```swift
struct VirtualFolderEditorView: View {
    @Environment(\.dismiss) private var dismiss
    @StateObject private var viewModel: VirtualFolderEditorViewModel
    let onSave: (VirtualFolder) -> Void

    init(folder: VirtualFolder? = nil, onSave: @escaping (VirtualFolder) -> Void) {
        _viewModel = StateObject(wrappedValue: VirtualFolderEditorViewModel(folder: folder))
        self.onSave = onSave
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("General") {
                    TextField("Name", text: $viewModel.name)
                    IconPicker(selected: $viewModel.icon)
                }

                Section("Filter") {
                    // Item types
                    Toggle("Include Notes", isOn: $viewModel.includeNotes)
                    Toggle("Include Tasks", isOn: $viewModel.includeTasks)

                    // Status filter (for tasks)
                    if viewModel.includeTasks {
                        Picker("Task Status", selection: $viewModel.taskStatus) {
                            Text("All").tag(TaskStatusFilter.all)
                            Text("Active").tag(TaskStatusFilter.active)
                            Text("Completed").tag(TaskStatusFilter.completed)
                        }

                        Stepper("Min Priority: \(viewModel.minPriority ?? 0)",
                                value: Binding(
                                    get: { viewModel.minPriority ?? 1 },
                                    set: { viewModel.minPriority = $0 }
                                ),
                                in: 1...5)
                    }
                }

                Section("Sort") {
                    Picker("Sort by", selection: $viewModel.sortField) {
                        ForEach(SortFieldOption.allCases) { option in
                            Text(option.label).tag(option)
                        }
                    }

                    Picker("Direction", selection: $viewModel.sortDirection) {
                        Text("Ascending").tag("asc")
                        Text("Descending").tag("desc")
                    }
                }
            }
            .navigationTitle(viewModel.isEditing ? "Edit Smart Folder" : "New Smart Folder")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        viewModel.save { folder in
                            onSave(folder)
                            dismiss()
                        }
                    }
                    .disabled(viewModel.name.isEmpty)
                }
            }
        }
    }
}
```

- [ ] 🟥 Create VirtualFolderEditorView
- [ ] 🟥 Filter configuration UI
- [ ] 🟥 Sort configuration UI
- [ ] 🟥 Update plan docs

### 8.6.5: Write XCTest UI Tests

- [ ] 🟥 Write test for virtual folder list
- [ ] 🟥 Write test for creating virtual folder
- [ ] 🟥 Write test for filtering results
- [ ] 🟥 Update plan docs

---

## File Summary

New files:

**Shared:**

- `packages/shared/src/types/virtual-folder.ts`
- `packages/shared/src/crdt/virtual-folder-doc.ts`
- `packages/shared/src/filters/filter-evaluator.ts`
- `packages/shared/src/filters/sort-evaluator.ts`
- `packages/shared/src/repositories/virtual-folder-repository.ts`

**Desktop:**

- `packages/desktop/src/renderer/components/VirtualFolderList.tsx`
- `packages/desktop/src/renderer/components/VirtualFolderDialog.tsx`
- `packages/desktop/src/renderer/components/FilterBuilder.tsx`
- `packages/desktop/src/renderer/components/SortBuilder.tsx`
- `packages/desktop/src/renderer/components/FolderViewHeader.tsx`
- `packages/desktop/src/renderer/hooks/useVirtualFolders.ts`
- `packages/desktop/e2e/virtual-folders.spec.ts`

**iOS:**

- `packages/ios/NoteCove/Models/VirtualFolder.swift`
- `packages/ios/NoteCove/Views/VirtualFolderListView.swift`
- `packages/ios/NoteCove/Views/VirtualFolderEditorView.swift`
- `packages/ios/NoteCove/Views/VirtualFolderResultsView.swift`
- `packages/ios/NoteCove/ViewModels/VirtualFolderEditorViewModel.swift`
- `packages/ios/NoteCoveUITests/VirtualFolderUITests.swift`

---

## Completion Checklist

- [ ] Virtual folder CRDT implemented
- [ ] Filter engine working correctly
- [ ] Desktop UI complete
- [ ] iOS support complete
- [ ] Folder view sorting/filtering works
- [ ] All unit tests pass
- [ ] All E2E tests pass
- [ ] PLAN.md updated with progress
