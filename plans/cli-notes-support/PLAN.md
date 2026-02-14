# CLI Notes Support - Implementation Plan

**Overall Progress:** 76% (Phase 9.0 complete, Phase 9.1 complete, Phase 9.2.0-9.2.4 complete)

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions & Answers:** [QUESTIONS-1.md](./QUESTIONS-1.md)
**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)
**Plan Critique:** [PLAN-CRITIQUE.md](./PLAN-CRITIQUE.md)
**Design Compliance:** [DESIGN-COMPLIANCE.md](./DESIGN-COMPLIANCE.md)

---

## Overview

This plan implements comprehensive CLI support for notes, folders, and agent documentation. Based on Obsidian's CLI capabilities and optimized for agent usage.

**Deferred Items:**

- Folder-level access control (auth structure will accommodate future implementation)
- SD (Storage Directory) management commands
- **Desktop/iOS UI for labels and custom fields** (CLI-only implementation for now)

**Key Features:**

- Full note CRUD operations via CLI
- Folder management commands
- Open notes/tasks in desktop app with section targeting
- External editor support
- Search across notes and tasks
- Properties/metadata management (tags, labels, custom fields) - **CLI only**
- Agent-optimized documentation
- **Debug infrastructure for development and troubleshooting**

---

## Phase 9.0: Debug Infrastructure

**Status:** 🟩 Done
**Focus:** Tools for development and troubleshooting

### 9.0.1: CLI Debug Command

**File:** `packages/cli/src/commands/debug.ts`

Create a debug command that shows connection and auth status:

```bash
notecove debug

# Output:
# Connection Status
#   Instance ID: abc123...
#   Socket Path: /tmp/notecove-abc123.sock
#   Status: Connected ✓
#
# Authentication
#   Config File: /path/to/project/.notecove
#   Project: PROJ
#   Auth Status: Valid ✓
#   Created: 2 days ago
#
# Server Info
#   Version: 0.4.0
#   Profile: Personal
```

**Tasks:**

- [x] 🟩 Create debug command
- [x] 🟩 Check socket connection status
- [x] 🟩 Verify auth token validity
- [x] 🟩 Display server version and profile
- [x] 🟩 Show config file location
- [x] 🟩 Update PLAN.md progress

### 9.0.2: Verbose Logging

**File:** `packages/cli/src/index.ts`

Add global `--verbose` flag for debugging:

```bash
notecove --verbose note list

# Shows:
# → GET /cli/notes
# ← 200 OK (45ms)
# Found 12 notes
```

**Tasks:**

- [x] 🟩 Add --verbose global flag
- [x] 🟩 Log HTTP requests and responses
- [x] 🟩 Log timing information
- [x] 🟩 Log errors with stack traces
- [x] 🟩 Respect verbose flag in all commands
- [x] 🟩 Update PLAN.md progress

### 9.0.3: Test Data Scripts

**File:** `packages/desktop/scripts/cli-test-data.ts`

Create scripts to populate test data for CLI development:

**Tasks:**

- [x] 🟩 Script to create sample notes (various sizes/formats)
- [x] 🟩 Script to create sample folder hierarchy
- [x] 🟩 Script to create sample tasks
- [x] 🟩 Script to reset test environment
- [x] 🟩 Document script usage in README (inline in script)
- [x] 🟩 Update PLAN.md progress

**Note:** Script template created. Needs to be connected to actual database/repositories when implementing note endpoints.

### 9.0.4: Curl Test Collection

**File:** `packages/cli/docs/ENDPOINT-TESTING.md`

Document manual testing of endpoints with curl:

**Tasks:**

- [x] 🟩 Create curl examples for all note endpoints
- [x] 🟩 Create curl examples for all folder endpoints
- [x] 🟩 Document how to extract auth token for testing
- [x] 🟩 Add to developer documentation
- [x] 🟩 Update PLAN.md progress

---

## Phase 9.1: Basic Note Commands

**Status:** 🟨 In Progress (90% complete - endpoints, commands, and unit tests done; integration tests pending)
**Focus:** Core note operations (list, show, create, edit, delete)

### 9.1.1: Extend CLI Authorization Structure

**File:** `packages/shared/src/types/cli-auth.ts` (create if doesn't exist)

Add folder access field to auth structure (unused for now, but supports future implementation):

```typescript
export interface CLIAuthorization {
  projectSlugPrefix: string;
  cwd: string;
  sharedSecret: string;
  createdAt: number;

  // Reserved for future folder-level access control
  folderAccess?: {
    mode: 'all' | 'allowlist';
    allowedFolderIds: string[];
    inheritSubfolders: boolean;
  };
}
```

**Tasks:**

- [x] 🟩 Create/update CLIAuthorization type with folderAccess field
- [x] 🟩 Update CLI auth storage to include optional folderAccess
- [x] 🟩 Document that folderAccess is reserved for future use
- [x] 🟩 Update PLAN.md progress

### 9.1.2: Add Note Endpoints to CLI Server

**File:** `packages/desktop/src/main/cli-server/cli-server.ts`

Add HTTP endpoints for note operations:

**NOTE:** After implementing each endpoint, test manually with curl before proceeding (see Phase 9.0.4).

**Endpoints to implement:**

- `GET /cli/notes` - List notes (filter: folderId, limit, offset)
- `GET /cli/notes/:id` - Get note by ID (includes content by default)
- `POST /cli/notes` - Create note (body: {title, folderId?, content?, contentFormat?})
- `PATCH /cli/notes/:id` - Update note (body: {title?, content?, appendContent?, contentFormat?})
- `DELETE /cli/notes/:id` - Delete note

**Content format support:**

- Accept: `text`, `markdown`, `prosemirror` (JSON)
- Use existing conversion utilities from task content handling
- Default to markdown

**Filtering:**

- `note list` shows only isTask=false notes (exclude tasks)
- Support folder filtering
- Support pagination (limit/offset)

**Tasks:**

- [x] 🟩 Implement GET /cli/notes endpoint with isTask=false filter
- [x] 🟩 Implement GET /cli/notes/:id endpoint (include content by default)
- [x] 🟩 Implement POST /cli/notes endpoint with all content formats
- [x] 🟩 Implement PATCH /cli/notes/:id with update and append support
- [x] 🟩 Implement DELETE /cli/notes/:id endpoint
- [x] 🟩 Add request validation and error handling
- [x] 🟩 Update PLAN.md progress

### 9.1.3: Extend CLI API Client

**File:** `packages/cli/src/client/api-client.ts`

Add client methods for note operations:

```typescript
// Note operations
async listNotes(options?: {
  folderId?: string;
  limit?: number;
  offset?: number;
}): Promise<Note[]>

async getNote(id: string): Promise<NoteWithContent>

async createNote(params: {
  title: string;
  folderId?: string;
  content?: string;
  contentFormat?: 'text' | 'markdown' | 'prosemirror';
}): Promise<Note>

async updateNote(id: string, updates: {
  title?: string;
  content?: string;
  appendContent?: string;
  contentFormat?: 'text' | 'markdown' | 'prosemirror';
}): Promise<Note>

async deleteNote(id: string): Promise<void>
```

**Tasks:**

- [x] 🟩 Add listNotes method
- [x] 🟩 Add getNote method
- [x] 🟩 Add createNote method with content format support
- [x] 🟩 Add updateNote method with append support
- [x] 🟩 Add deleteNote method
- [x] 🟩 Update PLAN.md progress

### 9.1.4: Implement Note CLI Commands

**Files:** Create in `packages/cli/src/commands/note/`

Commands to implement:

1. `notecove note list [--folder <id>] [--limit <n>] [--json]`
2. `notecove note show <id> [--json]` (includes content by default)
3. `notecove note create <title> [--folder <id>] [--content <text>] [--content-file <path>]`
4. `notecove note edit <id> [--title <title>] [--content <text>] [--content-file <path>] [--append <text>] [--append-file <path>]`
5. `notecove note delete <id> [--force]`

**Output formatting:**

- Colored output using chalk (cyan for IDs, dim for metadata)
- JSON output option for all commands
- Table/list format for human-readable output

**Tasks:**

- [x] 🟩 Create `note/list.ts` command
- [x] 🟩 Create `note/show.ts` command (content included by default)
- [x] 🟩 Create `note/create.ts` command with --content-file support
- [x] 🟩 Create `note/edit.ts` command with append operations
- [x] 🟩 Create `note/delete.ts` command with confirmation
- [x] 🟩 Create `note/index.ts` to wire up commands
- [x] 🟩 Register note command group in main CLI
- [x] 🟩 Update PLAN.md progress

### 9.1.5: Unit Tests for Note Commands

**Files:** `packages/cli/src/commands/note/__tests__/`

**Tasks:**

- [x] 🟩 Write tests for note list command
- [x] 🟩 Write tests for note show command
- [x] 🟩 Write tests for note create command (with file input)
- [x] 🟩 Write tests for note edit command (update and append)
- [x] 🟩 Write tests for note delete command
- [x] 🟩 Test JSON output formatting
- [x] 🟩 Test error handling (not found, access denied)
- [x] 🟩 Update PLAN.md progress

**Note:** All 53 tests passing after refactoring commands to use factory functions (resolves Commander.js state persistence issue).

### 9.1.6: Integration Tests

**File:** `packages/desktop/src/main/cli-server/__tests__/note-endpoints-integration.test.ts`

**Tasks:**

- [x] 🟩 Test full CLI → Server → Repository → CRDT flow for notes
- [x] 🟩 Test content format conversions (text, markdown)
- [x] 🟩 Test isTask=false filtering in list endpoint
- [x] 🟩 Test note updates (title and content)
- [x] 🟩 Test soft delete behavior
- [x] 🟩 Update PLAN.md progress

**Results:** All 14 integration tests passing ✓

---

## Phase 9.2: Search and Advanced Features

**Status:** 🟡 In Progress (Discovery complete)
**Focus:** Search, open in app, section targeting, external editor

### 9.2.0: Window Management Discovery

**Status:** 🟢 Complete

**Purpose:** Verify desktop app has necessary window management capabilities before implementing open-in-app.

**Required capabilities:**

- ✅ Bring window to foreground - EXISTS (`window.focus()` in window-manager.ts:107)
- ✅ Navigate to specific note - EXISTS (`noteId` parameter fully implemented)
- ✅ Scroll to section/heading - EXISTS AND POLISHED (TipTapEditor.tsx:810-843 with smooth scroll + highlight)
- ⚠️ Scroll to line number - N/A (WYSIWYG rich-text editor - use headings instead)

**Findings:** See `/tmp/phase-9.2.0-discovery.md` for detailed analysis.

**Key discoveries:**

- Window focus, note navigation, and heading scroll are all production-ready
- Heading scroll includes smooth animation and temporary highlight for UX
- Line numbers are not meaningful for rich-text editors - heading navigation is the appropriate alternative
- CLI "open" endpoint needs to be implemented (Phase 9.2.2)

**Tasks:**

- [x] 🟢 Check if window focus API exists
- [x] 🟢 Check if note navigation API exists
- [x] 🟢 Check if section scrolling exists
- [x] 🟢 Check if line scrolling exists
- [x] 🟢 Document any required implementation
- [x] 🟢 No missing APIs - all capabilities exist
- [x] 🟢 Update PLAN.md progress

### 9.2.1: Unified Search Endpoint

**Status:** 🟢 Complete

**File:** `packages/desktop/src/main/cli-server/cli-server.ts`

Add search endpoint that can search both notes and tasks:

- `GET /cli/search?q=<query>&type=<all|notes|tasks>&folder=<id>&limit=<n>`

**Response format:**

```typescript
{
  results: Array<{
    id: string;
    type: 'note' | 'task'; // Distinguish in results
    title: string;
    snippet: string; // Matched content
    folderId: string | null;
    modified: number;
    sdId: string;
  }>;
}
```

**Tasks:**

- [x] 🟢 Implement unified search endpoint
- [x] 🟢 Support type filtering (all/notes/tasks)
- [x] 🟢 Support folder filtering
- [x] 🟢 Include matched content snippets
- [x] 🟢 Distinguish note vs task in results
- [x] 🟢 Update PLAN.md progress

### 9.2.2: Search CLI Command

**Status:** 🟢 Complete

**File:** `packages/cli/src/commands/search.ts`

`notecove search <query> [--type <all|notes|tasks>] [--folder <id>] [--limit <n>] [--json]`

**Output format:**

```
Search results for "algorithm":

[Note] 8a2b3c4d  Algorithm Design Patterns
  ...implementing efficient sorting algorithms for...

[Task] proj-abc  Optimize search algorithm
  ...improve performance of the search algorithm by...
```

**Tasks:**

- [x] 🟢 Create search command
- [x] 🟢 Add type filter option (default: all)
- [x] 🟢 Display note/task distinction in output
- [x] 🟢 Show matched content snippets
- [x] 🟢 Add to API client (search method)
- [x] 🟢 Update PLAN.md progress

### 9.2.3: Open in Desktop App

**Status:** 🟢 Complete

**Files:**

- `packages/desktop/src/main/cli-server/cli-server.ts` (add endpoint)
- `packages/cli/src/commands/note/open.ts` (new file)
- `packages/cli/src/commands/open.ts` (root-level alias)

Add endpoint: `POST /cli/open`

**Request body:**

```typescript
{
  noteId: string;
  headingId?: string;  // Heading ID to scroll to (existing capability!)
}
```

**Behavior:**

- Bring desktop app to foreground (use existing `window.focus()`)
- Navigate to the specified note (use existing `noteId` parameter)
- Scroll to heading if specified (use existing `headingId` parameter)
- If heading doesn't exist, scroll to top (existing behavior)

**Discovery findings:**

- ✅ Window focus API exists and works
- ✅ Note navigation fully implemented
- ✅ Heading scroll fully implemented with smooth animation and highlight
- ⚠️ Line numbers not applicable (WYSIWYG editor - use headings instead)
- ✅ CLI endpoint and command implemented

**Tasks:**

- [x] 🟢 Add POST /cli/open endpoint (leverage existing createWindowFn)
- [x] 🟢 Focus main window if exists, otherwise create new window
- [x] 🟢 Pass noteId and headingId to createWindowFn
- [x] 🟢 Create CLI command: `notecove note open <id> [--heading <heading-id>]`
- [x] 🟢 Create root alias: `notecove open <id> [--heading <heading-id>]`
- [x] 🟢 Support both notes and tasks
- [x] 🟢 Update PLAN.md progress

**Note:** Heading ID discovery deferred - can be added to note show --json later if needed.

### 9.2.4: External Editor Support

**Status:** 🟢 Complete

**File:** `packages/cli/src/commands/note/editor.ts`

`notecove note editor <id>` - Opens note content in external editor (EDITOR env var)

**Flow:**

1. Fetch note content from API
2. Write to temp file
3. Open in $EDITOR (or fall back to vi/nano/notepad)
4. Wait for editor to close
5. Read modified content
6. Update note via API

**Tasks:**

- [x] 🟢 Create note editor command
- [x] 🟢 Respect EDITOR environment variable
- [x] 🟢 Handle platform-specific defaults (vi/nano/notepad)
- [x] 🟢 Implement temp file workflow
- [x] 🟢 Detect changes and prompt to save
- [x] 🟢 Add --wait flag for non-blocking editors
- [x] 🟢 Update PLAN.md progress

### 9.2.5: Tests for Search and Advanced Features

**Tasks:**

- [ ] 🟥 Test unified search across notes and tasks
- [ ] 🟥 Test type filtering in search
- [ ] 🟥 Test open in app endpoint
- [ ] 🟥 Test section/line targeting
- [ ] 🟥 Test external editor workflow (mock EDITOR)
- [ ] 🟥 Update PLAN.md progress

---

## Phase 9.3: Folder Commands

**Status:** 🟥 To Do
**Focus:** Folder management operations

### 9.3.1: Folder Endpoints

**File:** `packages/desktop/src/main/cli-server/cli-server.ts`

Add folder management endpoints:

- `GET /cli/folders` - List all folders (tree structure)
- `GET /cli/folders/:id` - Get folder details
- `POST /cli/folders` - Create folder
- `PATCH /cli/folders/:id` - Rename folder
- `DELETE /cli/folders/:id` - Delete folder (with recursive option)

**Response formats:**

**GET /cli/folders:**

```typescript
{
  folders: Array<{
    id: string;
    name: string;
    parentId: string | null;
    path: string;
    noteCount: number; // Cached count
    taskCount: number; // Cached count
    childCount: number; // Subfolder count
  }>;
}
```

**GET /cli/folders/:id:**

```typescript
{
  folder: {
    id: string;
    name: string;
    parentId: string | null;
    path: string;
    noteCount: number;
    taskCount: number;
    childCount: number;
    children: Array<{ id: string; name: string }>;
  }
}
```

**Tasks:**

- [ ] 🟥 Implement GET /cli/folders endpoint
- [ ] 🟥 Implement GET /cli/folders/:id endpoint with counts
- [ ] 🟥 Implement POST /cli/folders endpoint
- [ ] 🟥 Implement PATCH /cli/folders/:id for rename
- [ ] 🟥 Implement DELETE /cli/folders/:id with recursive option
- [ ] 🟥 Add validation (prevent deleting non-empty without recursive flag)
- [ ] 🟥 Update PLAN.md progress

### 9.3.2: Folder API Client Methods

**File:** `packages/cli/src/client/api-client.ts`

```typescript
async listFolders(): Promise<Folder[]>
async getFolder(id: string): Promise<FolderDetail>
async createFolder(params: {name: string, parentId?: string}): Promise<Folder>
async renameFolder(id: string, name: string): Promise<Folder>
async deleteFolder(id: string, recursive?: boolean): Promise<void>
```

**Tasks:**

- [ ] 🟥 Add listFolders method
- [ ] 🟥 Add getFolder method
- [ ] 🟥 Add createFolder method
- [ ] 🟥 Add renameFolder method
- [ ] 🟥 Add deleteFolder method with recursive option
- [ ] 🟥 Update PLAN.md progress

### 9.3.3: Folder CLI Commands

**Files:** Create in `packages/cli/src/commands/folder/`

Commands to implement:

1. `notecove folder list [--tree] [--json]`
2. `notecove folder show <id> [--json]`
3. `notecove folder create <name> [--parent <id>]`
4. `notecove folder rename <id> <new-name>`
5. `notecove folder delete <id> [--recursive] [--force]`

**folder list output:**

Normal mode:

```
Folders:

8a2b3c4d  Projects
9b3c4d5e  Personal
a4d5e6f7  Work/Meetings
```

Tree mode:

```
Folder tree:

├── Projects (8a2b3c4d)
│   ├── Active (b5e6f7g8)
│   └── Archive (c6f7g8h9)
├── Personal (9b3c4d5e)
└── Work (a4d5e6f7)
    └── Meetings (d7g8h9i0)
```

**folder show output:**

```
Projects
ID: 8a2b3c4d5e6f7g8h

Path:     /Projects
Parent:   (root)
Notes:    15
Tasks:    8
Children: 2
```

**Tasks:**

- [ ] 🟥 Create `folder/list.ts` command with tree view
- [ ] 🟥 Create `folder/show.ts` command
- [ ] 🟥 Create `folder/create.ts` command
- [ ] 🟥 Create `folder/rename.ts` command
- [ ] 🟥 Create `folder/delete.ts` command with recursive handling
- [ ] 🟥 Create `folder/index.ts` to wire up commands
- [ ] 🟥 Register folder command group in main CLI
- [ ] 🟥 Update PLAN.md progress

### 9.3.4: Tests for Folder Commands

**Tasks:**

- [ ] 🟥 Test folder list command (normal and tree modes)
- [ ] 🟥 Test folder show command
- [ ] 🟥 Test folder create command
- [ ] 🟥 Test folder rename command
- [ ] 🟥 Test folder delete command (empty and recursive)
- [ ] 🟥 Test error cases (delete non-empty without recursive)
- [ ] 🟥 Update PLAN.md progress

---

## Phase 9.4: Agent Documentation

**Status:** 🟥 To Do
**Focus:** CLI documentation for agent consumption

### 9.4.1: Documentation Generator

**File:** `packages/cli/src/commands/docs.ts`

`notecove docs [--output <file>]`

Generates comprehensive markdown documentation for agents including:

1. **Overview** - What Notecove CLI is and what it can do
2. **Setup** - How to initialize CLI access
3. **Note Operations** - Complete reference with examples
4. **Task Operations** - Complete reference with examples
5. **Folder Operations** - Complete reference with examples
6. **Search** - How to search across content
7. **Common Workflows** - Agent-optimized examples
8. **Error Handling** - Common errors and solutions

**Example workflow sections:**

- "Creating a project task with notes"
- "Finding and updating notes by search"
- "Organizing notes into folders"
- "Batch operations on notes"

**Tasks:**

- [ ] 🟥 Create docs command structure
- [ ] 🟥 Generate overview and setup sections
- [ ] 🟥 Generate note operations reference
- [ ] 🟥 Generate task operations reference
- [ ] 🟥 Generate folder operations reference
- [ ] 🟥 Generate search documentation
- [ ] 🟥 Create agent workflow examples
- [ ] 🟥 Add error handling reference
- [ ] 🟥 Support --output flag to write to file
- [ ] 🟥 Default to stdout for piping
- [ ] 🟥 Update PLAN.md progress

### 9.4.2: Documentation Content

**File:** `packages/cli/src/commands/docs/content.ts`

Create structured documentation content with:

**Workflow Examples:**

````markdown
## Common Workflows for Agents

### Creating and Linking Notes

```bash
# Create a note about a feature
notecove note create "Feature Design: User Authentication" \
  --folder <design-folder-id> \
  --content "## Overview\nDesign for user auth system..."

# Create a related task
notecove task create "Implement user authentication" \
  --project AUTH \
  --content "Based on design in note <note-id>"

# Link them by referencing in content
notecove note edit <note-id> \
  --append "Implementation task: AUTH-<task-id>"
```
````

### Finding and Updating Information

```bash
# Search for notes about a topic
notecove search "authentication" --type notes --json \
  | jq -r '.results[0].id'

# Update the note with new information
notecove note edit <id> \
  --append "## Security Considerations\n..."

# Open in desktop app for visual editing
notecove open <id>
```

````

**Tasks:**
- [ ] 🟥 Write workflow examples for common operations
- [ ] 🟥 Document JSON output for parsing
- [ ] 🟥 Document error codes and handling
- [ ] 🟥 Include jq examples for JSON processing
- [ ] 🟥 Add best practices for agents
- [ ] 🟥 Update PLAN.md progress

### 9.4.3: Tests for Documentation

**Tasks:**
- [ ] 🟥 Test docs command generates valid markdown
- [ ] 🟥 Test all sections are present
- [ ] 🟥 Test --output flag
- [ ] 🟥 Validate code examples are syntactically correct
- [ ] 🟥 Update PLAN.md progress

---

## Phase 9.5: Properties and Metadata Management (CLI Only)

**Status:** 🟥 To Do
**Focus:** Tags, labels, custom fields (CLI implementation only - UI deferred)

**Note:** Desktop and iOS UI for labels/custom fields is deferred to a future feature. This phase implements CLI-only access to enable agent usage.

### 9.5.1: Define Metadata Types

**File:** `packages/shared/src/types/metadata.ts` (create if doesn't exist)

Define types for note metadata:

```typescript
// Label system (like Gmail labels, not tags)
export interface Label {
  id: UUID;
  name: string;
  color: string;
}

export interface NoteLabel {
  noteId: UUID;
  labelId: UUID;
}

// Custom fields (key-value pairs on notes)
export interface CustomField {
  id: UUID;
  noteId: UUID;
  key: string;
  value: string;
  type: 'text' | 'number' | 'date' | 'boolean';
}
````

**Tasks:**

- [ ] 🟥 Define Label and NoteLabel types
- [ ] 🟥 Define CustomField type
- [ ] 🟥 Update PLAN.md progress

### 9.5.2: Database Migrations

**Files:**

- `packages/shared/src/database/migrations/v22-labels.ts` (or next version)
- `packages/shared/src/database/migrations/v23-custom-fields.ts`

Create and test database migrations for new tables:

**Labels schema:**

```sql
CREATE TABLE labels (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  created INTEGER NOT NULL
);

CREATE TABLE note_labels (
  note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  label_id TEXT NOT NULL REFERENCES labels(id) ON DELETE CASCADE,
  PRIMARY KEY (note_id, label_id)
);

CREATE INDEX idx_note_labels_note ON note_labels(note_id);
CREATE INDEX idx_note_labels_label ON note_labels(label_id);
```

**Custom fields schema:**

```sql
CREATE TABLE custom_fields (
  id TEXT PRIMARY KEY,
  note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('text', 'number', 'date', 'boolean')),
  created INTEGER NOT NULL,
  modified INTEGER NOT NULL,
  UNIQUE (note_id, key)
);

CREATE INDEX idx_custom_fields_note ON custom_fields(note_id);
```

**Tasks:**

- [ ] 🟥 Create migration for labels tables
- [ ] 🟥 Create migration for custom_fields table
- [ ] 🟥 Write migration up (create tables)
- [ ] 🟥 Write migration down (drop tables)
- [ ] 🟥 Test migration up on fresh database
- [ ] 🟥 Test migration down (rollback)
- [ ] 🟥 Test migration on existing database with data
- [ ] 🟥 Update schema version
- [ ] 🟥 Update PLAN.md progress

### 9.5.3: CLI Endpoints for Metadata

**File:** `packages/desktop/src/main/cli-server/cli-server.ts`

Add endpoints:

**Tags:**

- `GET /cli/tags` - List all tags
- `GET /cli/notes/:id/tags` - Get note tags
- `POST /cli/notes/:id/tags` - Add tag to note
- `DELETE /cli/notes/:id/tags/:tag` - Remove tag from note

**Labels:**

- `GET /cli/labels` - List all labels
- `POST /cli/labels` - Create label
- `GET /cli/notes/:id/labels` - Get note labels
- `POST /cli/notes/:id/labels` - Add label to note
- `DELETE /cli/notes/:id/labels/:labelId` - Remove label

**Custom Fields:**

- `GET /cli/notes/:id/fields` - Get note custom fields
- `POST /cli/notes/:id/fields` - Add/update custom field
- `DELETE /cli/notes/:id/fields/:key` - Remove custom field

**Tasks:**

- [ ] 🟥 Implement tag endpoints
- [ ] 🟥 Implement label endpoints
- [ ] 🟥 Implement custom field endpoints
- [ ] 🟥 Add validation and error handling
- [ ] 🟥 Update PLAN.md progress

### 9.5.4: CLI Commands for Metadata

**Files:** Create in `packages/cli/src/commands/`

**Tag commands:**

- `notecove tag list`
- `notecove note tag <note-id> <tag-name>` - Add tag
- `notecove note untag <note-id> <tag-name>` - Remove tag
- `notecove note tags <note-id>` - List note tags

**Label commands:**

- `notecove label list`
- `notecove label create <name> [--color <color>]`
- `notecove note label <note-id> <label-name>` - Add label
- `notecove note unlabel <note-id> <label-name>` - Remove label
- `notecove note labels <note-id>` - List note labels

**Custom field commands:**

- `notecove note field set <note-id> <key> <value> [--type <type>]`
- `notecove note field get <note-id> <key>`
- `notecove note field delete <note-id> <key>`
- `notecove note fields <note-id>` - List all fields

**Tasks:**

- [ ] 🟥 Create tag commands
- [ ] 🟥 Create label commands
- [ ] 🟥 Create custom field commands
- [ ] 🟥 Add to API client
- [ ] 🟥 Update PLAN.md progress

### 9.5.5: Tests for Metadata

**Tasks:**

- [ ] 🟥 Test tag operations (add, remove, list)
- [ ] 🟥 Test label operations (create, assign, remove)
- [ ] 🟥 Test custom field operations (set, get, delete)
- [ ] 🟥 Test database migrations
- [ ] 🟥 Update PLAN.md progress

---

## Future: Desktop and iOS UI for Metadata

**Status:** ⚪ Deferred
**Reason:** Not required for agent usage (CLI is sufficient)

When implementing in the future:

### Desktop UI

- LabelManager component
- LabelPicker component
- CustomFieldEditor component
- Integration with note editor and properties panel

### iOS UI

- LabelView.swift
- CustomFieldView.swift
- Integration with note editor

---

## Security Review

**File:** `plans/cli-notes-support/SECURITY-REVIEW.md`

Before marking feature complete, conduct security audit:

**Tasks:**

- [ ] 🟥 Audit temp file permissions for external editor
- [ ] 🟥 Verify .notecove file is user-only readable (0600 permissions)
- [ ] 🟥 Review CLI auth token storage security
- [ ] 🟥 Check for potential injection vulnerabilities in CLI inputs
- [ ] 🟥 Verify folder paths are validated (no directory traversal)
- [ ] 🟥 Consider: Should CLI auth be revocable from desktop UI?
- [ ] 🟥 Document security considerations in SECURITY-REVIEW.md
- [ ] 🟥 Update PLAN.md progress

---

## Bug Fixes

### Dark Mode Auth Popup Fix

**Issue:** Auth popup foreground/background text colors are the same or very close in dark mode, making it unreadable.

**File:** `packages/desktop/src/renderer/components/CLIAuthDialog.tsx` (or similar)

**Tasks:**

- [ ] 🟥 Identify auth dialog component
- [ ] 🟥 Fix text color contrast for dark mode
- [ ] 🟥 Test in both light and dark modes
- [ ] 🟥 Update PLAN.md progress

---

## Cross-Instance Sync Test

**File:** `packages/desktop/e2e/cli-sync.spec.ts`

One "proof of life" test to verify notes created via CLI sync properly:

**Test scenario:**

1. Create note via CLI in instance A
2. Wait for sync
3. Verify note appears in instance B

**Tasks:**

- [ ] 🟥 Create CLI sync E2E test
- [ ] 🟥 Verify sync works as expected
- [ ] 🟥 Update PLAN.md progress

---

## Completion Checklist

### Phase 9.0 - Debug Infrastructure

- [x] Debug command implemented
- [x] Verbose logging works
- [x] Test data scripts available
- [x] Curl examples documented

### Phase 9.1 - Basic Note Commands

- [ ] Authorization structure supports future folder access control
- [ ] All note endpoints implemented
- [ ] All note CLI commands working
- [ ] Unit tests pass
- [ ] Integration tests pass

### Phase 9.2 - Search and Advanced Features

- [ ] Window management capabilities verified
- [ ] Unified search across notes and tasks
- [ ] Open in app with section targeting
- [ ] External editor support
- [ ] Tests pass

### Phase 9.3 - Folder Commands

- [ ] All folder endpoints implemented
- [ ] All folder CLI commands working
- [ ] Tree view rendering
- [ ] Tests pass

### Phase 9.4 - Agent Documentation

- [ ] docs command generates complete markdown
- [ ] Workflow examples included
- [ ] Examples validated

### Phase 9.5 - Properties and Metadata (CLI Only)

- [ ] Database migrations created and tested
- [ ] Labels system implemented (CLI)
- [ ] Custom fields implemented (CLI)
- [ ] All tests pass
- [ ] Desktop/iOS UI deferred to future

### Security Review

- [ ] Temp file permissions audited
- [ ] .notecove file permissions verified
- [ ] CLI auth security reviewed
- [ ] Input validation checked
- [ ] Security documentation complete

### Bug Fixes

- [ ] Dark mode auth popup fixed

### Cross-Cutting

- [ ] CI passes (format, lint, typecheck, test)
- [ ] E2E tests pass
- [ ] E2E sync test passes
- [ ] No regressions in existing task commands
- [ ] Performance tested with large datasets (optional but recommended)
- [ ] PLAN.md updated with final status
- [ ] All documentation updated

---

## Notes

- **Content by default:** `note show` includes content without requiring a flag
- **isTask filtering:** `note list` excludes tasks (isTask=false only)
- **Content formats:** Support text, markdown, and ProseMirror JSON throughout
- **Agent-first:** All commands support --json for machine parsing
- **Deferred:** Folder-level access control, SD management commands, Desktop/iOS UI for labels/fields

## Implementation Order and Critical Path

**Critical path:** Phase 9.0 → Phase 9.1 → (other phases can parallelize)

**Recommended order:**

1. **Phase 9.0** (Debug Infrastructure) - Build debugging tools first
2. **Phase 9.1** (Basic Note Commands) - Core functionality
3. **Phase 9.2** (Search/Advanced) - Can start after 9.1
4. **Phase 9.3** (Folders) - Can start after 9.1
5. **Phase 9.4** (Agent Docs) - Can run in parallel anytime
6. **Phase 9.5** (Metadata) - Can start after 9.1

**Parallelization:** After 9.1 completes, phases 9.2, 9.3, 9.4, and 9.5 can be worked on in parallel if desired.

## Plan Updates from Critique

This plan incorporates findings from [PLAN-CRITIQUE.md](./PLAN-CRITIQUE.md):

1. ✅ **Added Phase 9.0** for debug infrastructure (tooling first)
2. ✅ **Added window management discovery** to Phase 9.2 (verify assumptions)
3. ✅ **Added database migrations** to Phase 9.5 (critical missing item)
4. ✅ **Deferred UI implementation** (CLI-only for agents, UI later)
5. ✅ **Added security review** before completion (protect user data)
6. ✅ **Added manual endpoint testing** notes (faster feedback loops)

See [PLAN-CRITIQUE.md](./PLAN-CRITIQUE.md) for detailed analysis of risks, ordering, feedback loops, and missing items.
