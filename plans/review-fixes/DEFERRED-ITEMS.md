# Deferred Review Items

Fix the remaining items from `plans/codebase-review/REVIEW.md` that were deferred from the `review-fixes` branch. These are real issues but were out of scope for the initial bug fix + storage consolidation work.

## Architecture Issues

- **ARCH-2**: Decompose `packages/desktop/src/main/index.ts` (1695-line god file) — extract app lifecycle, SD init, profile selection, instance registry, CLI server into focused modules
- **ARCH-3**: Decompose `packages/desktop/src/renderer/src/App.tsx` (1818-line god component with ~50 state variables) — extract into focused hooks and sub-components
- **ARCH-4**: Decompose `packages/ios/NoteCove/Database/DatabaseManager.swift` (102KB+ god object) — extract into focused extensions or separate managers per entity type
- **ARCH-5**: iOS/desktop schema divergence (iOS version 14 vs desktop version 26) — design a schema compatibility matrix or shared schema generation strategy
- **ARCH-6**: Shotgun surgery for new fields (15+ file changes across 2 languages) — design a codegen or protocol approach to reduce touch points
- **ARCH-8**: `reloadItem` duplicates `reloadNote` in `sd-watcher-callbacks.ts` — 140+ lines of near-identical code that has already diverged in behavior

## Medium Priority

- **MED-2**: `IPCHandlers` constructor takes 17 positional parameters — refactor to options/dependencies object
- **MED-3**: IPC types not enforced end-to-end — channel strings are the sole link between preload and main handler types
- **MED-4**: `@tiptap/suggestion` version 2.x in shared vs 3.x in desktop — major version mismatch
- **MED-5**: No shared `tsconfig.base.json`; desktop strict flags not in shared
- **MED-6**: `AppError`/`ConsoleLogger` infrastructure built but unused — adopt across codebase
- **MED-7**: iOS NoteListView loads CRDT for folder breadcrumbs (ADR violation) — should read from DB
- **MED-8**: Stale closure in App.tsx SD deletion handler — uses state values instead of refs
- **MED-9**: No cancellation in `fetchNoteMetadata` — rapid note changes could show wrong title
- **MED-10**: iOS CRDTManager+Tasks.swift — 12 methods x ~50 lines of identical boilerplate
- **MED-11**: iOS bridge classes are pure passthrough (450+ lines of 1-line delegations)
- **MED-12**: CORS `origin: true` with `credentials: true` on web server — overly permissive
- **MED-14**: `generateBase32Id` duplicated 3 times across packages
- **MED-15**: `restoreTask` uses raw SQL bypassing DatabaseManager

## Low Priority

- **LOW-1**: `hasDeletedAncestor()` is O(n\*d) — should use Map for O(1) lookups
- **LOW-2**: JSON.parse of vector clocks from DB has no error handling — should fallback to `{}`
- **LOW-3**: crash-recovery.ts sets offset to 0 after recovery — forces full re-read
- **LOW-4**: No path traversal validation on note/task IDs used in file paths
- **LOW-5**: Note discovery does O(N) individual DB lookups — batch `WHERE id IN (...)`
- **LOW-6**: `useTasks.ts` has 13 hooks with duplicated state/effect patterns
- **LOW-7**: Triple-duplicated text extraction in TipTapEditor.tsx
- **LOW-8**: Triple-duplicated reorder pattern in NotesListPanel.tsx
- **LOW-9**: Skipped race condition test for CRDT sequence violation
- **LOW-10**: Test copies private function instead of testing real code
- **LOW-11**: Dual date library usage (date-fns + dayjs)
- **LOW-12**: 12 unused `sdURL` bindings in CRDTManager+Tasks.swift
- **LOW-13**: `_Concurrency.Task` instead of `Task` throughout iOS — model shadows Swift's Task
- **LOW-14**: `attachment.ts` not re-exported from `types/index.ts`
- **LOW-15**: IPC handler test mock boilerplate duplicated across 12 files

## Suggested Phasing

These could be grouped into focused branches:

1. **God file decomposition** (ARCH-2, ARCH-3, ARCH-4) — biggest impact, biggest effort
2. **iOS consolidation** (ARCH-4, MED-10, MED-11, MED-15, LOW-12, LOW-13) — iOS-specific cleanup
3. **Desktop quality** (ARCH-8, MED-2, MED-8, MED-9, MED-12, LOW-6, LOW-7, LOW-8) — renderer + main process cleanup
4. **Cross-platform alignment** (ARCH-5, ARCH-6, MED-3, MED-5) — schema/typing unification
5. **Tooling/infra** (MED-4, MED-6, MED-14, LOW-11, LOW-15) — dependencies and logging
6. **Small fixes** (LOW-1 through LOW-5, LOW-9, LOW-10, LOW-14) — quick wins
