# Data Flow Lint — Implementation Plan

**Overall Progress:** `40%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions:** [Q1](./QUESTIONS-1.md) | [Q2](./QUESTIONS-2.md) | [Q3](./QUESTIONS-3.md)
**Verification:** [VERIFICATION.md](./VERIFICATION.md)

## Summary of Decisions

| Decision                 | Choice                                                                  |
| ------------------------ | ----------------------------------------------------------------------- |
| iOS scope                | Lint reads + writes (ban all CRDTManager from Views)                    |
| Desktop                  | `eslint-plugin-boundaries` + `@typescript-eslint/no-restricted-imports` |
| Yjs in renderer          | Ban except via eslint-disable                                           |
| iOS lint tool            | SwiftSyntax-based CLI tool                                              |
| iOS service layer        | Extend bridge pattern (domain-specific bridges)                         |
| Fix extractHeadings      | Yes, in this branch                                                     |
| DatabaseManager in Views | Keep (reads from DB are correct per ADR)                                |
| DebugUtilitiesView       | Allowlisted — debug tooling may inspect CRDT state                      |
| Scope                    | All in one branch                                                       |

## Risks

| Risk                                                | Mitigation                                                                                                                             |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| SwiftSyntax version must match Xcode toolchain      | Pin version in Package.swift, document which Xcode version it targets                                                                  |
| `eslint-plugin-boundaries` lacks `allowTypeImports` | Verified: renderer types are in `src/renderer/src/types/`, not imported from main. If issues arise, move shared types to `src/common/` |
| 74 call site refactor is large                      | Interleave bridge creation with refactoring (one domain at a time), verify iOS build after each batch                                  |

## Tasks

- [x] 🟩 **Phase 1: Fix extractHeadings read violation (highest severity)**
  - [x] 🟩 Verify `DatabaseManager.shared.getHeadingsForNote()` exists and is populated during write/sync paths
  - [x] 🟩 Write tests: 3 new DB tests for headings cache (getFromDB, emptyWhenNull, upsertUpdate)
  - [x] 🟩 Replace CRDT fallback in TipTapWebView.swift with pure DB read (`getHeadingsFromDB`)
  - [x] 🟩 Fixed flaky `testObserveNotesReturnsValueObservation` (test isolation issue)
  - [x] 🟩 Tests pass, iOS build passes
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Phase 2: Desktop ESLint boundary rules**
  - [x] 🟩 Install `eslint-plugin-boundaries`
  - [x] 🟩 Configure zones: `renderer`, `main`, `preload`
  - [x] 🟩 Add rule: renderer cannot import from main (boundaries/element-types)
  - [x] 🟩 Add `@typescript-eslint/no-restricted-imports` to ban `yjs` in renderer files
  - [x] 🟩 Add eslint-disable comments for legitimate Yjs usage (5 editor/debug files)
  - [x] 🟩 Verified: `import type` from main is allowed by boundaries plugin by default (no disable needed)
  - [x] 🟩 Tests exempt from yjs restriction
  - [x] 🟩 Desktop lint passes with same error count as baseline (all pre-existing)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Phase 3: SwiftSyntax lint tool**
  - [x] 🟩 Create SPM package at `tools/swift-data-flow-lint/`
  - [x] 🟩 Write 13 tests: violations (shared access, let binding, try calls, stored var), non-violations (CRDT dir, bridges, DB dir, services, DatabaseManager in views, comments, strings), allowlist, location info
  - [x] 🟩 Implement: SwiftSyntax AST visitor for `CRDTManager` references via MemberAccessExprSyntax + DeclReferenceExprSyntax
  - [x] 🟩 Allowlist via --allowlist flag (DebugUtilitiesView.swift)
  - [x] 🟩 Output: file:line:column: error: message format
  - [x] 🟩 SwiftSyntax 600.x pinned (Swift 6.x / Xcode 16+); README documents requirements
  - [x] 🟩 72 violations detected in current codebase (excluding allowlisted DebugUtilitiesView)
  - [x] 🟩 CI script at `tools/lint-ios-data-flow.sh`
  - [x] 🟩 Update PLAN.md

- [ ] 🟥 **Phase 4: iOS bridges + refactor (interleaved by domain)**
  - Each sub-phase: create bridge → refactor Views → run lint tool → verify iOS build
  - [ ] 🟥 **4a: NoteDataBridge** (20+ calls across NoteEditorView, NoteListView, CommentPanelView, TipTapWebView, NoteInfoView)
    - [ ] 🟥 Create `NoteDataBridge.swift` — wrap: saveSnapshotAndUpdateMetadata, closeNote, togglePinNote, saveNoteUpdate, comment thread ops
    - [ ] 🟥 Refactor NoteEditorView, NoteListView, CommentPanelView, TipTapWebView, NoteInfoView
    - [ ] 🟥 Run lint tool + iOS build
  - [ ] 🟥 **4b: TaskDataBridge** (24+ calls across TaskDetailView, TaskListView, CreateTaskView, TipTapWebView)
    - [ ] 🟥 Create `TaskDataBridge.swift` — wrap: saveTaskSnapshotAndUpdateMetadata, saveTaskUpdate, updateTaskTitle, task comment ops
    - [ ] 🟥 Refactor TaskDetailView, TaskListView, CreateTaskView, TipTapWebView
    - [ ] 🟥 Run lint tool + iOS build
  - [ ] 🟥 **4c: FolderDataBridge** (7 calls across FolderTreeView, SmartFolderEditorView, SmartFoldersSidebarSection)
    - [ ] 🟥 Create `FolderDataBridge.swift` — wrap: folder CRUD, smart folder ops
    - [ ] 🟥 Refactor FolderTreeView, SmartFolderEditorView, SmartFoldersSidebarSection
    - [ ] 🟥 Run lint tool + iOS build
  - [ ] 🟥 **4d: ProjectDataBridge** (8 calls across ProjectDetailView, ProjectListView, CreateProjectView, StateEditorView, TypeEditorView)
    - [ ] 🟥 Create `ProjectDataBridge.swift` — wrap: updateProject, archiveProject, purgeProject, restoreProject, state/type ops
    - [ ] 🟥 Refactor ProjectDetailView, ProjectListView, CreateProjectView, StateEditorView, TypeEditorView
    - [ ] 🟥 Run lint tool + iOS build
  - [ ] 🟥 **4e: BoardDataBridge** (5 calls across KanbanBoardView, BoardEditorView)
    - [ ] 🟥 Create `BoardDataBridge.swift` — wrap: board/kanban CRUD ops
    - [ ] 🟥 Refactor KanbanBoardView, BoardEditorView
    - [ ] 🟥 Run lint tool + iOS build
  - [ ] 🟥 Run SwiftSyntax lint tool — verify 0 violations (excluding allowlisted DebugUtilitiesView)
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **Phase 5: Final verification**
  - [ ] 🟥 Run full CI: format, lint, typecheck, test, iOS build
  - [ ] 🟥 Run SwiftSyntax lint tool — 0 violations
  - [ ] 🟥 Run desktop lint — passes with boundary rules
  - [ ] 🟥 Code review
  - [ ] 🟥 Update PLAN.md to 100%

## Design Compliance

| Document                               | Checked | Findings                                                                                                                                                                                |
| -------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ADR/architecture/data-flow.md`        | ✅      | Plan enforces all 5 rules. UI reads from DB only (Rule 1, 3, 4). Writes go through middle layer/bridges (Rule 2). CRDT remains authoritative (Rule 5). extractHeadings violation fixed. |
| `ADR/Storage_Implementation_Tenets.md` | ✅      | Tenets #5 (cache CRDT in DB), #8 (UI reads from DB), #9 (sync updates DB + signals UI) all satisfied.                                                                                   |

## Deferred Items

None
