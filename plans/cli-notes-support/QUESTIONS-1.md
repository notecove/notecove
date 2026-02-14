# Phase 1: Analysis & Questions

## Status: In Progress

## Context

Based on my exploration of the notecove-4 codebase, I've found:

1. **CLI infrastructure is comprehensive** - Full task management CLI exists with HTTP-over-Unix-socket communication
2. **Authorization system exists** - Shared secret-based auth with approval flow
3. **Notes are CRDT-backed** - Yjs documents with SQLite metadata cache
4. **Tasks are a specialized form of notes** - `isTask` discriminator, tasks have note_id as primary key

## Relevant Design Documents

Based on my analysis, the following design documents should be consulted:

1. **Storage/CRDT Architecture:**
   - `ADR/storage/format-design.md` - How notes are stored as CRDT documents
   - `ADR/storage/yjs-sync-architecture.md` - How Yjs sync works

2. **IPC Protocol:**
   - `ADR/integration/ipc-protocol.md` - IPC patterns (if exists) - should check if this covers CLI server protocol

3. **Testing Strategy:**
   - `ADR/testing/README.md` - Full catalog of testing strategies

**Question 1:** Are there additional design docs that cover the CLI server protocol or note management patterns that I should review?

## Core Architecture Questions

### Q1: Note Commands Scope

The original Phase 9 plan describes both note and folder commands. Looking at Obsidian's CLI capabilities:

**Obsidian CLI Features (2026):**

- Open notes/vaults
- Create/edit/delete notes
- Search content
- Manage frontmatter/properties
- Open notes with section/heading targeting
- Vault management

**Current Notecove CLI:**

- Task management (comprehensive)
- Project management
- No note-specific commands
- No folder management

**Questions:**

- **Q1a:** Should we implement a full suite of note commands similar to the task commands (list, show, create, edit, delete, search)?
  yes
- **Q1b:** Should we add folder commands (list, show, create, delete) as in the original Phase 9 plan?
  yes
- **Q1c:** Should we support opening notes in the desktop app from CLI (like Obsidian's URI protocol)?
  yes, and also tasks
- **Q1d:** Should we support section/heading targeting when opening notes?
  yes

### Q2: Folder Access Control

The original Phase 9 plan includes extensive folder-level access control:

- `FolderAccessConfig` with allowlist/all modes
- UI for configuring which folders a CLI instance can access
- Per-folder authorization validation

**Current Implementation:**

- CLI authorization is per-project with `projectSlugPrefix`
- No folder-level restrictions currently
- Tasks can be in any folder within the project

**Questions:**

- **Q2a:** Is folder-level access control a requirement for this phase, or can we defer it?
  No
- **Q2b:** If deferring, should we design the auth structure to accommodate it later (add `folderAccess` field now but leave it unused)?
  yes
- **Q2c:** For the initial implementation, should CLI have access to all notes in the project's SD?
  yes

### Q3: Content Format Handling

The CLI server currently supports multiple content formats for tasks:

- Plain text (converted to Yjs)
- Markdown (converted to ProseMirror JSON → Yjs)
- JSON (ProseMirror structure)

**Questions:**

- **Q3a:** For note content operations, which formats should we support? (Plain text, Markdown, ProseMirror JSON)
  all
- **Q3b:** Should we support content file input (--content-file) like in Phase 9 plan?
  yes
- **Q3c:** Should we support append operations (--append, --append-file)?
  yes
- **Q3d:** Should `note show` include content by default or require a flag like `--content`?
  show content by default

### Q4: Agent Documentation Output

The prompt requests: "the cli to output documentation for consumption by agents on how to use the tool"

**Questions:**

- **Q4a:** What format should this documentation be? (Markdown, JSON schema, plain text)
  markdown - as agents consume this well

- **Q4b:** Should this be a CLI command (e.g., `notecove docs`) or generated files?
  cli command

- **Q4c:** Should it include examples of common workflows for agents?
  YES

- **Q4d:** Should it cover API-level details (endpoints, request/response formats) or just CLI command usage?
  just CLI usage

### Q5: Search Capabilities

Current task search uses FTS5 with title and content. Notes also have FTS5 index.

**Questions:**

- **Q5a:** Should note search support the same filters as task search (folder, limit)?
  YES
- **Q5b:** Should we support searching across both notes AND tasks simultaneously?
  YES
- **Q5c:** Should search results distinguish between notes and tasks?
  yes

### Q6: Note vs Task Distinction

Tasks are notes with `isTask=true` and additional metadata. When listing/showing notes:

~~!! I don't know that's true -- AFAIK, it's not in any ADRs~~

**UPDATE:** This IS documented in `ADR/task-crdt-structure.md`:

- "Tasks in NoteCove are notes with `isTask=true` metadata"
- Tasks use the same Y.Doc structure as notes, with additional task-specific fields
- Notes (isTask=false) extract title from content; tasks (isTask=true) store title separately in metadata

**Questions:**

- **Q6a:** Should `note list` include tasks, or only "pure" notes (isTask=false)?
  Just notes
- **Q6b:** If including tasks, should they be visually distinguished in output?
  N/A
- **Q6c:** Should there be a filter flag like `--include-tasks` or `--only-notes`?
  N/A

### Q7: Obsidian-Inspired Features

Based on Obsidian CLI (2026 release), they support:

**Additional features to consider:**

- **Properties/Frontmatter management** - Obsidian allows setting/getting note properties
- **Vault switching** - We have profiles/SDs, should we add SD switching commands?
- **Opening with editor** - Obsidian's community CLI supports opening in external editor

**Questions:**

- **Q7a:** Should we add property/metadata management for notes (tags, custom fields)?
  in our case, we have tags, but they're something different. But labels yes, and custom fields, yes
  We probably want ui treatment of custom fields in ios and desktop

- **Q7b:** Should we support opening notes in external editor (EDITOR env var)?
  yes, if an agent has an editor tool that it uses, that would unlock it.

- **Q7c:** Should we add SD (Storage Directory) management commands?
  Not today -- maybe at some point, but I'm not ready for it.

- **Q7d:** Are there other Obsidian CLI features we should prioritize?

Nope

## Verification Strategy

### Automated Testing Options

Based on `ADR/testing/`, applicable strategies:

1. **Unit Tests:**
   - CLI command parsing and validation
   - API client note methods
   - CLI server note endpoint handlers
   - Note content format conversions

2. **E2E Tests (Playwright):**
   - Create note via CLI, verify in desktop UI
   - Edit note in desktop, verify via CLI
   - Test access control when implemented

3. **Integration Tests:**
   - Full CLI → Server → Repository → CRDT flow
   - Multiple concurrent CLI operations

**Questions:**

- **Q8a:** Should we follow the same testing pattern as tasks (unit + integration)?
  yes

- **Q8b:** Do we need E2E tests for CLI, or are unit+integration sufficient?
  e2e would be good to have

- **Q8c:** Should we test cross-instance sync for notes created via CLI?
  Just one simple one -- it should be using all the normal sync stuff if this is built in any reasonable way I'd think. so just one for "proof of life" should be enough.

### Manual Verification

Items that likely can't be automated:

1. **CLI Authorization Flow:**
   - User approves CLI access in desktop UI
   - Shared secret is properly generated and saved
   - (Could potentially be automated with Playwright)

2. **Output Formatting:**
   - Colored output displays correctly in terminal
   - Tree views render properly
   - Error messages are helpful

**Question Q8d:** Can you think of other aspects that would require manual verification?

Nothing comes to mind, but in dark mode, the current auth popup is unreadable as the foreground and background text of the part where it says who's connecting is the same or very close.

## Implementation Scope Questions

### Q9: Phasing

The original Phase 9 plan is quite large (folder access control + note commands + folder commands).

**Questions:**

- **Q9a:** Should we split this into sub-phases? For example:
  - Phase 9.1: Basic note commands (list, show, create, edit, delete)
  - Phase 9.2: Search and advanced features
  - Phase 9.3: Folder commands
  - Phase 9.4: Folder-level access control
- **Q9b:** Or should we implement everything in one phase but defer folder access control?

Sub-phases

### Q10: Priority Features

Given that we want to enable agent usage:

**Questions:**

- **Q10a:** What are the minimum viable note commands for agent usage? (I'm thinking: list, show, create, edit/append, search)
  yes
- **Q10b:** Are folder commands necessary for agents, or can they work with flat note access?
  yes
- **Q10c:** Should agents be able to manage tags/properties?
  yes

## Feature Matrix

Here's a comparison of what exists vs what's proposed:

| Feature         | Tasks (Current)    | Notes (Proposed)         | Status       |
| --------------- | ------------------ | ------------------------ | ------------ |
| List            | ✅ With filtering  | ❓ Needs filters defined | Question Q1a |
| Show            | ✅ With details    | ❓ Content included?     | Question Q3d |
| Create          | ✅ Rich options    | ❓ Content input?        | Question Q3b |
| Edit            | ✅ Multi-field     | ❓ Append support?       | Question Q3c |
| Delete          | ✅ With confirm    | ❓ Same pattern?         | Question Q1a |
| Search          | ✅ FTS5            | ❓ Filters?              | Question Q5a |
| Comments        | ✅ Full CRUD       | ❌ Not for notes         | Out of scope |
| Ready           | ✅ (task-specific) | N/A                      | N/A          |
| Folder mgmt     | N/A                | ❓ Needed?               | Question Q1b |
| Folder auth     | N/A                | ❓ Defer?                | Question Q2a |
| Open in app     | N/A                | ❓ Like Obsidian?        | Question Q1c |
| External editor | N/A                | ❓ Like notesmd-cli?     | Question Q7b |
| Properties      | N/A                | ❓ Frontmatter?          | Question Q7a |

## Next Steps

Once you answer these questions, I will:

1. Create a prioritized plan (PLAN.md)
2. Document the verification strategy (VERIFICATION.md)
3. Ensure design document compliance
4. Move to Phase 2 (plan review) and Phase 3 (critique)
