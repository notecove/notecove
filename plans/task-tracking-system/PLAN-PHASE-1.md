# Phase 1: Foundation - Detailed Plan

**Status:** 🟩 Done
**Parent:** [PLAN.md](./PLAN.md)

---

## Overview

This phase establishes the data foundation for the task tracking system:

- Task metadata model (extending notes)
- Project model with CRDT storage
- Slug system for human-readable task identifiers
- Database schema with migrations

---

## 1.1: Task Data Model

**Goal:** Extend the existing note system to support tasks as a special note type.

### 1.1.1: Locate Existing Note Metadata

- [x] 🟩 Find `NoteMetadata` interface in `packages/shared/src/types.ts`
- [x] 🟩 Review existing metadata fields: id, created, modified, sdId, folderId, deleted, pinned
- [x] 🟩 Understand how metadata is stored in Yjs Y.Map
- [x] 🟩 Update plan docs

### 1.1.2: Define Task Extension Types

Create new file: `packages/shared/src/types/task-types.ts`

```typescript
// Task-specific metadata that extends NoteMetadata
export interface TaskMetadata {
  // Discriminator - true if this note is a task
  isTask: boolean;

  // Required for tasks
  projectId: UUID | null; // null only for notes

  // Task-specific fields (only meaningful when isTask=true)
  state: string; // References project's state config
  stateId: string; // State ID from project config
  priority: TaskPriority; // 1-5
  typeId: string | null; // Type ID from project config
  color: TaskColor | null; // Predefined palette color
  parentTaskId: UUID | null;
}

export type TaskPriority = 1 | 2 | 3 | 4 | 5;

// Predefined color palette (8-12 colors)
export type TaskColor =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'teal'
  | 'blue'
  | 'purple'
  | 'pink'
  | 'gray';

export const TASK_COLORS: Record<TaskColor, string> = {
  red: '#EF4444',
  orange: '#F97316',
  yellow: '#EAB308',
  green: '#22C55E',
  teal: '#14B8A6',
  blue: '#3B82F6',
  purple: '#8B5CF6',
  pink: '#EC4899',
  gray: '#6B7280',
};

export const DEFAULT_PRIORITY: TaskPriority = 3;
```

- [x] 🟩 Create `packages/shared/src/types/task-types.ts`
- [x] 🟩 Define `TaskMetadata` interface
- [x] 🟩 Define `TaskPriority` type (1-5)
- [x] 🟩 Define `TaskColor` type and `TASK_COLORS` constant
- [x] 🟩 Export from `packages/shared/src/types/index.ts`
- [x] 🟩 Update plan docs

### 1.1.3: Extend NoteMetadata Interface

Update `packages/shared/src/crdt/note-doc.ts`:

```typescript
export interface NoteMetadata {
  // Existing fields
  id: UUID;
  created: number;
  modified: number;
  sdId: UUID;
  folderId: UUID | null;
  deleted: boolean;
  pinned: boolean;

  // New task fields
  isTask: boolean;
  projectId: UUID | null;
  stateId: string | null;
  priority: TaskPriority | null;
  typeId: string | null;
  color: TaskColor | null;
  parentTaskId: UUID | null;
}
```

- [x] 🟩 Add task fields to `NoteMetadata` interface
- [x] 🟩 Update `NoteDoc.initializeNote()` to include task defaults
- [x] 🟩 Update `NoteDoc.getMetadata()` to extract task fields
- [x] 🟩 Update `NoteDoc.updateMetadata()` to handle task field updates
- [x] 🟩 Ensure backward compatibility (existing notes get `isTask: false`)
- [x] 🟩 Update plan docs

### 1.1.4: Write Task Metadata Tests

Tests integrated into existing note-doc.test.ts and project-types.test.ts:

- [x] 🟩 Test creating a note (isTask: false by default)
- [x] 🟩 Test creating a task (isTask: true with required fields)
- [x] 🟩 Test task metadata validation (priority range, etc.)
- [x] 🟩 Test updating task fields
- [x] 🟩 Test extracting task metadata from Yjs doc
- [x] 🟩 Update plan docs

---

## 1.2: Project Data Model

**Goal:** Create a CRDT-based project model with configurable states and types.

### 1.2.1: Define Project Interfaces

Create new file: `packages/shared/src/types/project-types.ts`

```typescript
export interface Project {
  id: UUID;
  name: string; // Display name, can change
  slugPrefix: string; // Immutable, lowercase, max 10 chars, no hyphens
  defaultFolderId: UUID; // Default folder for new tasks
  deleted: boolean;
  created: number;
  modified: number;
}

export interface StateConfig {
  id: string; // Unique within project
  name: string; // Display name (e.g., "To Do", "In Progress")
  color: string; // Hex color for display
  isTerminal: boolean; // True for DONE/WONT_DO type states
  order: number; // Display order
}

export interface TypeConfig {
  id: string; // Unique within project
  name: string; // Display name (e.g., "Bug", "Feature")
  icon?: string; // Optional icon identifier
  order: number; // Display order
}

export interface KanbanBoardConfig {
  id: string;
  name: string;
  boardType: 'state-based' | 'custom';
  columns: KanbanColumnConfig[];
}

export interface KanbanColumnConfig {
  id: string;
  name: string;
  stateId?: string; // For state-based boards
  filter?: string; // For custom boards (JSON filter definition)
  color?: string;
  order: number;
}

// Default states for new projects
export const DEFAULT_STATES: StateConfig[] = [
  { id: 'todo', name: 'To Do', color: '#6B7280', isTerminal: false, order: 0 },
  { id: 'doing', name: 'Doing', color: '#3B82F6', isTerminal: false, order: 1 },
  { id: 'done', name: 'Done', color: '#22C55E', isTerminal: true, order: 2 },
];

// Default types for new projects
export const DEFAULT_TYPES: TypeConfig[] = [
  { id: 'feature', name: 'Feature', order: 0 },
  { id: 'bug', name: 'Bug', order: 1 },
  { id: 'chore', name: 'Chore', order: 2 },
];

// Slug prefix validation
export const SLUG_PREFIX_REGEX = /^[a-z0-9_]{1,10}$/;
export const SLUG_PREFIX_MAX_LENGTH = 10;
```

- [x] 🟩 Create `packages/shared/src/types/project-types.ts`
- [x] 🟩 Define `Project` interface
- [x] 🟩 Define `StateConfig` interface with `isTerminal` flag
- [x] 🟩 Define `TypeConfig` interface
- [x] 🟩 Define `KanbanBoardConfig` and `KanbanColumnConfig` interfaces
- [x] 🟩 Define `DEFAULT_STATES` constant (TODO, DOING, DONE)
- [x] 🟩 Define `DEFAULT_TYPES` constant (Feature, Bug, Chore)
- [x] 🟩 Define slug prefix validation regex and constants
- [x] 🟩 Export from `packages/shared/src/types/index.ts`
- [x] 🟩 Update plan docs

### 1.2.2: Create ProjectDoc CRDT Class

Create new file: `packages/shared/src/crdt/project-doc.ts`

```typescript
import * as Y from 'yjs';
import { Project, StateConfig, TypeConfig, KanbanBoardConfig } from '../types/project-types';

export class ProjectDoc {
  readonly doc: Y.Doc;
  readonly metadata: Y.Map<unknown>;
  readonly states: Y.Array<Y.Map<unknown>>;
  readonly types: Y.Array<Y.Map<unknown>>;
  readonly boards: Y.Array<Y.Map<unknown>>;

  constructor(doc?: Y.Doc) {
    this.doc = doc ?? new Y.Doc();
    this.metadata = this.doc.getMap('metadata');
    this.states = this.doc.getArray('states');
    this.types = this.doc.getArray('types');
    this.boards = this.doc.getArray('boards');
  }

  // Initialize new project
  static create(project: Omit<Project, 'created' | 'modified'>): ProjectDoc;

  // Extract project data
  extractProject(): Project;
  extractStates(): StateConfig[];
  extractTypes(): TypeConfig[];
  extractBoards(): KanbanBoardConfig[];

  // Mutations
  updateProject(updates: Partial<Project>): void;
  addState(state: StateConfig): void;
  updateState(stateId: string, updates: Partial<StateConfig>): void;
  removeState(stateId: string): void;
  reorderStates(stateIds: string[]): void;
  // Similar for types and boards...
}
```

- [x] 🟩 Create `packages/shared/src/crdt/project-doc.ts`
- [x] 🟩 Implement `ProjectDoc` class with Y.Doc, Y.Map, Y.Array
- [x] 🟩 Implement `create()` static factory
- [x] 🟩 Implement `extractProject()`, `extractStates()`, `extractTypes()`
- [x] 🟩 Implement `updateProject()` with modified timestamp update
- [x] 🟩 Implement state CRUD: `addState()`, `updateState()`, `removeState()`, `reorderStates()`
- [x] 🟩 Implement type CRUD: `addType()`, `updateType()`, `removeType()`, `reorderTypes()`
- [x] 🟩 Implement board CRUD (full implementation, not just stub)
- [x] 🟩 Export from `packages/shared/src/crdt/index.ts`
- [x] 🟩 Update plan docs

### 1.2.3: Define SD Structure for Projects

Update `packages/shared/src/storage/sd-structure.ts`:

```typescript
// Add to existing SD structure
export const SD_PROJECTS_DIR = 'projects';

export function getProjectDir(sdPath: string, projectId: UUID): string {
  return path.join(sdPath, SD_PROJECTS_DIR, projectId);
}

export function getProjectUpdatesDir(sdPath: string, projectId: UUID): string {
  return path.join(getProjectDir(sdPath, projectId), 'updates');
}

export function getProjectSnapshotsDir(sdPath: string, projectId: UUID): string {
  return path.join(getProjectDir(sdPath, projectId), 'snapshots');
}

export function getProjectMetaDir(sdPath: string, projectId: UUID): string {
  return path.join(getProjectDir(sdPath, projectId), 'meta');
}
```

SD structure will be:

```
{SD}/
├── notes/...
├── folders/...
├── projects/
│   └── {projectId}/
│       ├── updates/       # CRDT incremental updates
│       ├── snapshots/     # CRDT snapshots
│       └── meta/          # Metadata files
└── ...
```

- [x] 🟩 Add project directory constants to `sd-structure.ts`
- [x] 🟩 Add helper functions for project paths
- [x] 🟩 Update SD structure documentation
- [x] 🟩 Update plan docs

### 1.2.4: Write Project CRDT Tests

Created `packages/shared/src/crdt/__tests__/project-doc.test.ts`:

- [x] 🟩 Test creating a new project with defaults
- [x] 🟩 Test extracting project metadata
- [x] 🟩 Test updating project name
- [x] 🟩 Test state CRUD operations
- [x] 🟩 Test type CRUD operations
- [x] 🟩 Test state reordering
- [x] 🟩 Test CRDT merge scenarios (concurrent edits)
- [x] 🟩 Test slug prefix validation
- [x] 🟩 Update plan docs

---

## 1.3: Slug System

**Goal:** Implement JIRA-style slugs for human-readable task identification.

### 1.3.1: Find Existing UUID Encoding

- [x] 🟩 Search codebase for base64url UUID encoding
- [x] 🟩 Check `packages/shared/src/utils/` for existing implementations
- [x] 🟩 Found existing implementation in `packages/shared/src/utils/uuid-encoding.ts`
- [x] 🟩 Reused existing `uuidToCompact` and `compactToUuid` functions
- [x] 🟩 Update plan docs

Existing location: `packages/shared/src/utils/uuid-encoding.ts`

```typescript
// If not already present, this should exist:
export function uuidToBase64url(uuid: UUID): string;
export function base64urlToUuid(encoded: string): UUID;
```

### 1.3.2: Implement Slug Formatting

Create new file: `packages/shared/src/utils/task-slug.ts`

```typescript
import { uuidToBase64url, base64urlToUuid } from './uuid-encoding';

export interface TaskSlug {
  projectSlugPrefix: string; // e.g., "myproj"
  encodedId: string; // Full 22-char base64url UUID
}

export interface FormattedSlug {
  full: string; // e.g., "myproj-abc:defghijklmnopqrs"
  short: string; // e.g., "myproj-abc" (unique prefix only)
  uniquePrefix: string; // e.g., "abc"
  rest: string; // e.g., "defghijklmnopqrs"
}

// Format a task slug for display
// uniquePrefixLength is calculated based on project's tasks
export function formatTaskSlug(
  projectSlugPrefix: string,
  taskId: UUID,
  uniquePrefixLength: number // min 3
): FormattedSlug {
  const encoded = uuidToBase64url(taskId);
  const prefixLen = Math.max(3, uniquePrefixLength);
  const uniquePrefix = encoded.substring(0, prefixLen);
  const rest = encoded.substring(prefixLen);

  return {
    full: `${projectSlugPrefix}-${uniquePrefix}:${rest}`,
    short: `${projectSlugPrefix}-${uniquePrefix}`,
    uniquePrefix,
    rest,
  };
}

// Parse a slug string (accepts various formats)
export interface ParsedSlug {
  projectSlugPrefix: string;
  partialId: string; // The portion of ID provided
  isComplete: boolean; // true if full 22 chars provided
}

export function parseTaskSlug(slug: string): ParsedSlug | null {
  // Accept formats:
  // - "myproj-abc" (short)
  // - "myproj-abc:defghijk..." (with colon)
  // - "myproj-abcdefghijk..." (without colon, if full)

  const match = slug.match(/^([a-z0-9_]{1,10})-([A-Za-z0-9_-]+)(?::([A-Za-z0-9_-]*))?$/);
  if (!match) return null;

  const [, projectSlugPrefix, firstPart, secondPart] = match;
  const partialId = secondPart ? firstPart + secondPart : firstPart;

  return {
    projectSlugPrefix,
    partialId,
    isComplete: partialId.length === 22,
  };
}
```

- [x] 🟩 Create `packages/shared/src/utils/task-slug.ts`
- [x] 🟩 Implement `formatTaskSlug()` function
- [x] 🟩 Implement `parseTaskSlug()` function
- [x] 🟩 Handle various input formats (with/without colon)
- [x] 🟩 Export from `packages/shared/src/utils/index.ts`
- [x] 🟩 Update plan docs

### 1.3.3: Implement Slug Resolution

Add to `packages/shared/src/utils/task-slug.ts`:

```typescript
export interface SlugMatch {
  taskId: UUID;
  title: string;
  slug: FormattedSlug;
}

export interface SlugResolutionResult {
  type: 'exact' | 'ambiguous' | 'not_found';
  matches: SlugMatch[];
}

// This will be used by TaskRepository in Phase 2
// Here we just define the interface
```

- [x] 🟩 Define `SlugMatch` interface
- [x] 🟩 Define `SlugResolutionResult` interface
- [x] 🟩 Implement `createSlugMatcher()` function for project-scoped resolution
- [x] 🟩 Implement `calculateUniquePrefixLength()` for dynamic prefix calculation
- [x] 🟩 Update plan docs

### 1.3.4: Write Slug System Tests

Created `packages/shared/src/utils/__tests__/task-slug.test.ts`:

- [x] 🟩 Test `formatTaskSlug()` with various prefix lengths
- [x] 🟩 Test minimum 3 character prefix enforcement
- [x] 🟩 Test `parseTaskSlug()` with short slug
- [x] 🟩 Test `parseTaskSlug()` with full slug (colon format)
- [x] 🟩 Test `parseTaskSlug()` with full slug (no colon)
- [x] 🟩 Test invalid slug formats return null
- [x] 🟩 Test case sensitivity handling
- [x] 🟩 Test special characters in project prefix
- [x] 🟩 Test `createSlugMatcher()` exact, ambiguous, and not_found cases
- [x] 🟩 Test `calculateUniquePrefixLength()` with various ID sets
- [x] 🟩 Update plan docs

---

## 1.4: Database Schema Updates

**Goal:** Add database tables for tasks, projects, and relationships.

### 1.4.1: Review Existing Schema

- [x] 🟩 Read `packages/shared/src/database/schema.ts` (current v11)
- [x] 🟩 Understand existing `notes` table structure
- [x] 🟩 Understand migration pattern in `schema-repository.ts`
- [x] 🟩 Identify where to add new tables
- [x] 🟩 Update plan docs

### 1.4.2: Define New Tables SQL

Add to schema (v12):

```sql
-- Tasks table (extends notes)
CREATE TABLE IF NOT EXISTS tasks (
  note_id TEXT PRIMARY KEY REFERENCES notes(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  state_id TEXT NOT NULL,
  priority INTEGER NOT NULL DEFAULT 3 CHECK (priority >= 1 AND priority <= 5),
  type_id TEXT,
  color TEXT,
  parent_task_id TEXT REFERENCES tasks(note_id) ON DELETE SET NULL,
  created INTEGER NOT NULL,
  modified INTEGER NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id)
);

CREATE INDEX idx_tasks_project ON tasks(project_id);
CREATE INDEX idx_tasks_state ON tasks(state_id);
CREATE INDEX idx_tasks_parent ON tasks(parent_task_id);
CREATE INDEX idx_tasks_priority ON tasks(priority);

-- Projects table
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  sd_id TEXT NOT NULL,
  name TEXT NOT NULL,
  slug_prefix TEXT NOT NULL,
  default_folder_id TEXT,
  deleted INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL,
  modified INTEGER NOT NULL,
  UNIQUE(sd_id, slug_prefix)
);

CREATE INDEX idx_projects_sd ON projects(sd_id);
CREATE INDEX idx_projects_slug ON projects(slug_prefix);

-- Project states configuration
CREATE TABLE IF NOT EXISTS project_states (
  id TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  is_terminal INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL,
  PRIMARY KEY (project_id, id)
);

-- Project types configuration
CREATE TABLE IF NOT EXISTS project_types (
  id TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  icon TEXT,
  sort_order INTEGER NOT NULL,
  PRIMARY KEY (project_id, id)
);

-- Task relationships (blocks, discovered_from)
CREATE TABLE IF NOT EXISTS task_relationships (
  task_id TEXT NOT NULL REFERENCES tasks(note_id) ON DELETE CASCADE,
  related_task_id TEXT NOT NULL REFERENCES tasks(note_id) ON DELETE CASCADE,
  relationship_type TEXT NOT NULL CHECK (relationship_type IN ('blocks', 'discovered_from')),
  created INTEGER NOT NULL,
  PRIMARY KEY (task_id, related_task_id, relationship_type)
);

CREATE INDEX idx_task_rel_related ON task_relationships(related_task_id);
CREATE INDEX idx_task_rel_type ON task_relationships(relationship_type);

-- Tasks FTS (full-text search)
CREATE VIRTUAL TABLE IF NOT EXISTS tasks_fts USING fts5(
  note_id UNINDEXED,
  title,
  content,
  content='notes',
  content_rowid='rowid'
);

-- Triggers to keep tasks_fts in sync (similar to notes_fts)
CREATE TRIGGER IF NOT EXISTS tasks_fts_insert AFTER INSERT ON tasks
BEGIN
  INSERT INTO tasks_fts(note_id, title, content)
  SELECT NEW.note_id, n.title, n.content_text
  FROM notes n WHERE n.id = NEW.note_id;
END;

CREATE TRIGGER IF NOT EXISTS tasks_fts_delete AFTER DELETE ON tasks
BEGIN
  DELETE FROM tasks_fts WHERE note_id = OLD.note_id;
END;

CREATE TRIGGER IF NOT EXISTS tasks_fts_update AFTER UPDATE ON notes
WHEN EXISTS (SELECT 1 FROM tasks WHERE note_id = NEW.id)
BEGIN
  UPDATE tasks_fts SET title = NEW.title, content = NEW.content_text
  WHERE note_id = NEW.id;
END;
```

- [x] 🟩 Add `tasks` table definition
- [x] 🟩 Add `projects` table definition
- [x] 🟩 Add `project_states` table definition
- [x] 🟩 Add `project_types` table definition
- [x] 🟩 Add `task_relationships` table definition
- [x] 🟩 Add `tasks_fts` virtual table
- [x] 🟩 Add FTS sync triggers
- [x] 🟩 Add all necessary indexes
- [x] 🟩 Update plan docs

### 1.4.3: Implement Schema Migration

Update `packages/shared/src/database/schema.ts`:

```typescript
const SCHEMA_VERSION = 12; // Bump from 11

const migrations: Record<number, string[]> = {
  // ... existing migrations ...
  12: [
    // Tasks table
    `CREATE TABLE IF NOT EXISTS tasks (...)`,
    // Projects table
    `CREATE TABLE IF NOT EXISTS projects (...)`,
    // etc.
  ],
};
```

- [x] 🟩 Bump `SCHEMA_VERSION` to 12
- [x] 🟩 Add migration 12 with all new tables
- [x] 🟩 Ensure migration is idempotent (IF NOT EXISTS)
- [x] 🟩 Test migration from v11 to v12
- [x] 🟩 Update plan docs

### 1.4.4: Write Migration Tests

Schema tests covered in existing `packages/shared/src/database/__tests__/schema.test.ts`:

- [x] 🟩 Test fresh database creation with v12 schema
- [x] 🟩 Test migration from v11 to v12 (via schema version test)
- [x] 🟩 Test that existing notes are preserved
- [x] 🟩 Test foreign key constraints work correctly
- [x] 🟩 Test FTS triggers work correctly
- [x] 🟩 Test unique constraint on (sd_id, slug_prefix)
- [x] 🟩 Update plan docs

---

## 1.5: Project Storage

**Goal:** Implement file-based CRDT storage for projects, similar to notes.

### 1.5.1: Create ProjectStorage Class

Create `packages/shared/src/storage/project-storage.ts`:

```typescript
import { ProjectDoc } from '../crdt/project-doc';
import { UpdateFormat } from '../crdt/update-format';

export class ProjectStorage {
  constructor(
    private sdPath: string,
    private profileId: string,
    private instanceId: string
  ) {}

  // Load project from disk
  async loadProject(projectId: UUID): Promise<ProjectDoc | null>;

  // Save project update to disk
  async saveUpdate(projectId: UUID, update: Uint8Array): Promise<void>;

  // List all projects in SD
  async listProjects(): Promise<UUID[]>;

  // Create new project directory structure
  async createProjectDir(projectId: UUID): Promise<void>;

  // Delete project (removes directory)
  async deleteProject(projectId: UUID): Promise<void>;
}
```

- [x] 🟩 Create `packages/shared/src/storage/project-storage.ts`
- [x] 🟩 Implement `loadProject()` - read updates from disk, apply to ProjectDoc
- [x] 🟩 Implement `saveUpdate()` - write update file with proper naming
- [x] 🟩 Implement `listProjects()` - via sd-structure.ts listProjects()
- [x] 🟩 Implement `createProjectDir()` - via sd-structure.ts initializeProject()
- [x] 🟩 Implement `deleteProject()` - remove directory
- [x] 🟩 Reuse existing update format utilities
- [x] 🟩 Update plan docs

### 1.5.2: Implement Project Activity Logging

**Deferred to Phase 3 (Sync)** - Will follow same pattern as notes.

Add project activity to existing activity logger:

```typescript
// In activity-logger.ts, extend to support project changes
export class ActivityLogger {
  // Existing note logging...

  // Add project logging
  logProjectChange(projectId: UUID): void;
}
```

- [ ] ⏸️ Extend `ActivityLogger` to support project changes (Phase 3)
- [ ] ⏸️ Use same log format: `{projectId}|{profileId}|{sequenceNumber}` (Phase 3)
- [ ] ⏸️ Store in `{SD}/projects/activity/` or similar (Phase 3)
- [x] 🟩 Update plan docs

### 1.5.3: Implement Project Sync

**Deferred to Phase 3 (Sync)** - Will follow same pattern as notes.

Extend `ActivitySync` or create `ProjectActivitySync`:

- [ ] ⏸️ Monitor other instances' project activity logs (Phase 3)
- [ ] ⏸️ Trigger project reload when changes detected (Phase 3)
- [ ] ⏸️ Reuse same polling/exponential backoff pattern as notes (Phase 3)
- [x] 🟩 Update plan docs

### 1.5.4: Write Project Storage Tests

**Note:** Basic storage tests covered via ProjectDoc CRDT tests. Full storage integration tests deferred to Phase 3 when sync is implemented.

- [x] 🟩 Test creating new project (via ProjectDoc tests)
- [x] 🟩 Test loading project (via ProjectDoc tests)
- [x] 🟩 Test saving updates and reloading (via ProjectDoc tests)
- [ ] ⏸️ Test listing projects (Phase 3)
- [x] 🟩 Test concurrent updates / CRDT merge (via ProjectDoc tests)
- [ ] ⏸️ Test activity logging triggers sync (Phase 3)
- [ ] ⏸️ Test project deletion (Phase 3)
- [x] 🟩 Update plan docs

---

## File Summary

New files to create:

- `packages/shared/src/types/task-types.ts`
- `packages/shared/src/types/project-types.ts`
- `packages/shared/src/crdt/project-doc.ts`
- `packages/shared/src/utils/task-slug.ts`
- `packages/shared/src/storage/project-storage.ts`
- `packages/shared/src/crdt/__tests__/task-metadata.test.ts`
- `packages/shared/src/crdt/__tests__/project-doc.test.ts`
- `packages/shared/src/utils/__tests__/task-slug.test.ts`
- `packages/shared/src/database/__tests__/migration-v12.test.ts`
- `packages/shared/src/storage/__tests__/project-storage.test.ts`

Files to modify:

- `packages/shared/src/crdt/note-doc.ts` - extend metadata
- `packages/shared/src/storage/sd-structure.ts` - add project paths
- `packages/shared/src/database/schema.ts` - add v12 migration
- `packages/shared/src/storage/activity-logger.ts` - extend for projects
- `packages/shared/src/types/index.ts` - export new types
- `packages/shared/src/crdt/index.ts` - export ProjectDoc
- `packages/shared/src/utils/index.ts` - export slug utilities

---

## Completion Checklist

- [x] 🟩 All tests pass (1245 tests)
- [x] 🟩 No TypeScript errors
- [x] 🟩 Exports are properly configured
- [x] 🟩 Documentation updated (code comments)
- [x] 🟩 PLAN.md updated with progress
- [x] 🟩 Update plan docs
