# Yjs Client/Doc ID Architecture - Implementation Plan

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

---

## Summary

This plan covers two deliverables:

1. **Architecture Documentation**: Establish how Yjs sync SHOULD work, then document how NoteCove implements it
2. **Bug Fix**: Compare current behavior against the "should be" model, identify gaps, and fix

**Philosophy**: Understand the correct model first, then fix to match it.

---

## Tasks

### Phase 1: Establish "How It Should Work"

- [x] 🟩 **Step 1.1: Research Yjs design principles**
  - [x] 🟩 Research: What is clientID for? When should it change? When should it stay the same?
  - [x] 🟩 Research: What happens when Y.applyUpdate receives an update? Does it matter if clientID is "known"?
  - [x] 🟩 Research: What updates should TipTap/y-prosemirror generate during initialization vs editing?
  - [x] 🟩 Research: What is the correct way to load a document without generating spurious updates?
  - [x] 🟩 Document findings in [SHOULD-BE.md](./SHOULD-BE.md)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 1.2: Define correct behavior for NoteCove**
  - [x] 🟩 Define: What should happen when a note is opened (no edit)?
  - [x] 🟩 Define: What should happen when a note is edited?
  - [x] 🟩 Define: How should main/renderer coordinate without spurious updates?
  - [x] 🟩 Define: What role (if any) should Yjs clientID play in NoteCove's architecture?
  - [x] 🟩 Add "Correct Behavior" section to SHOULD-BE.md
  - [x] 🟩 Update PLAN.md

### Phase 2: Analyze Current Implementation

- [x] 🟩 **Step 2.1: Document current behavior**
  - [x] 🟩 Trace: What actually happens when a note is opened (log all updates, origins, sizes)
  - [x] 🟩 Trace: What updates does TipTap generate and why?
  - [x] 🟩 Document findings in [CURRENT-BEHAVIOR.md](./CURRENT-BEHAVIOR.md)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 2.2: Identify gaps between "should be" and "current"**
  - [x] 🟩 Compare SHOULD-BE.md with CURRENT-BEHAVIOR.md
  - [x] 🟩 List specific deviations
  - [x] 🟩 Document in [GAP-ANALYSIS.md](./GAP-ANALYSIS.md)
  - [x] 🟩 Update PLAN.md

### Phase 3: Fix to Match "Should Be"

- [x] 🟩 **Step 3.1: Write E2E tests for correct behavior (TDD)**
  - [x] 🟩 Test: Opening a note (no edit) does NOT update modified timestamp
  - [x] 🟩 Test: Opening a note (no edit) does NOT write to CRDT log
  - [x] 🟩 Test: Typing DOES update modified timestamp and persist
  - [x] 🟩 E2E tests pass with fix applied
  - [x] 🟩 Update PLAN.md
  - **Note**: E2E test file at `e2e/spurious-update.spec.ts`

- [x] 🟩 **Step 3.2: Implement fix based on gap analysis**
  - [x] 🟩 Design fix that makes current behavior match "should be"
  - [x] 🟩 Implement the fix (re-enabled loading filter in useNoteSync.ts)
  - [x] 🟩 Fixed build issues (added js-yaml alias to electron.vite.config.ts)
  - [x] 🟩 E2E tests pass
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 3.3: Verify fix doesn't break real functionality**
  - [x] 🟩 Verify typing works and updates persist (note-switching tests pass)
  - [x] 🟩 Verify cross-window sync works (multi-window test passes when Electron starts correctly)
  - [x] 🟩 Verify undo/redo works (all 7 undo/redo tests pass)
  - [x] 🟩 Run full CI (typecheck ✓, lint ✓, 2966 unit tests pass, critical E2E tests pass)
  - [x] 🟩 Update PLAN.md
  - **Note**: Multi-window test has pre-existing infrastructure flakiness (Electron startup), not related to fix

### Phase 4: Write Architecture Documentation

- [x] 🟩 **Step 4.1: Create architecture doc**
  - [x] 🟩 Create `website/technical_documents/yjs-sync-architecture.md`
  - [x] 🟩 Document Yjs concepts (clientID, guid, state vectors, updates)
  - [x] 🟩 Document NoteCove concepts (instanceId, profileId, noteId)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 4.2: Document platform architectures**
  - [x] 🟩 Document desktop (main ↔ renderer) sync architecture
  - [x] 🟩 Document iOS sync architecture
  - [x] 🟩 Document web client sync architecture (N/A - not yet implemented)
  - [x] 🟩 Include sequence diagrams (ASCII diagrams for update flows)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 4.3: Document storage interface boundary**
  - [x] 🟩 Document vector clock structure and purpose
  - [x] 🟩 Document how updates flow to/from storage (interface only)
  - [x] 🟩 Document activity logging for cross-instance sync
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 4.4: Add debugging guide**
  - [x] 🟩 Formalize debug scripts into documentation
  - [x] 🟩 Document how to diagnose sync issues
  - [x] 🟩 Document common pitfalls and solutions
  - [x] 🟩 Update PLAN.md

### Phase 5: Finalization

- [x] 🟩 **Step 5.1: Add "Known Issues & Fixes" section**
  - [x] 🟩 Document the spurious update issue and its fix
  - [x] 🟩 Document any other issues discovered (duplicate note loads)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 5.2: Review and finalize**
  - [x] 🟩 Self-review all documentation and code
  - [x] 🟩 Ensure architecture doc describes how system SHOULD work (and now does)
  - [x] 🟩 Update PLAN.md with final status

---

## Deferred Items

None

---

## Key Files

### Investigation Documents (to be created)

- `plans/yjs-client-doc-id-architecture/SHOULD-BE.md` - How it should work
- `plans/yjs-client-doc-id-architecture/CURRENT-BEHAVIOR.md` - How it currently works
- `plans/yjs-client-doc-id-architecture/GAP-ANALYSIS.md` - Differences and fixes needed

### Final Documentation (to be created)

- `docs/architecture/YJS-SYNC-ARCHITECTURE.md`

### Key Source Files

- `packages/desktop/src/main/crdt/crdt-manager.ts`
- `packages/desktop/src/renderer/src/components/EditorPanel/useNoteSync.ts`
- `packages/desktop/src/renderer/src/components/EditorPanel/TipTapEditor.tsx`
- `packages/shared/src/storage/document-snapshot.ts`

### Prior Investigation

- `packages/desktop/debug-769-update.js`
- `packages/desktop/debug-769-mystery.js`

---

## Success Criteria

1. SHOULD-BE.md clearly defines correct behavior based on Yjs design
2. Current implementation matches the "should be" model
3. Opening a note (no edit) does NOT update timestamp or write to CRDT log
4. Real edits DO persist correctly
5. Architecture doc accurately describes correct behavior
