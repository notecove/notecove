# Feature Implementation Plan: Organize Technical Documents

**Overall Progress:** `100%` (14/14 steps complete)

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Questions & Answers:** [QUESTIONS-1.md](./QUESTIONS-1.md) | [QUESTIONS-PLAN-1.md](./QUESTIONS-PLAN-1.md)

## Summary

Move technical documents from `website/technical_documents/` to new `ADR/` directory structure. Remove documents that are no longer needed (going closed source). Add CLAUDE.md instructions for future sessions to read relevant ADRs.

## Tasks:

### Setup & Preparation

- [x] 🟩 **Step 1: Create ADR directory structure**
  - [x] 🟩 Create `ADR/` directory at repo root
  - [x] 🟩 Create subdirectories: `storage/`, `architecture/`, `integration/`
  - [x] 🟩 Update PLAN.md with progress

### Document Migration

- [x] 🟩 **Step 2: Restore yjs-sync-architecture.md from git history**
  - [x] 🟩 Restore file from commit `0cf47afc` to temp location
  - [x] 🟩 Verify content is complete (427 lines)
  - [x] 🟩 Update PLAN.md with progress

- [x] 🟩 **Step 3: Move storage-related documents to ADR/storage/**
  - [x] 🟩 Move `STORAGE-FORMAT-DESIGN.md` to `ADR/storage/format-design.md`
  - [x] 🟩 Add frontmatter (status: active, date: 2025-11-22, tags: [storage, crdt, yjs, file-format, sync])
  - [x] 🟩 Move `STORAGE-SUPPLEMENTAL.md` to `ADR/storage/supplemental.md`
  - [x] 🟩 Add frontmatter (status: active, date: 2025-11-22, tags: [storage, platform, debug, desktop, ios])
  - [x] 🟩 Move restored `yjs-sync-architecture.md` to `ADR/storage/yjs-sync-architecture.md`
  - [x] 🟩 Add frontmatter (status: active, date: 2025-01-24, tags: [yjs, sync, crdt, desktop, ios])
  - [x] 🟩 Update PLAN.md with progress

- [x] 🟩 **Step 4: Move architecture documents to ADR/architecture/**
  - [x] 🟩 Move `cross-sd-move-state-machine.md` to `ADR/architecture/cross-sd-move-state-machine.md`
  - [x] 🟩 Add frontmatter (status: active, date: 2025-11-23, tags: [architecture, state-machine, cross-sd, sync, recovery])
  - [x] 🟩 Update PLAN.md with progress

- [x] 🟩 **Step 5: Move integration documents to ADR/integration/**
  - [x] 🟩 Move `ipc-protocol.md` to `ADR/integration/ipc-protocol.md`
  - [x] 🟩 Add frontmatter (status: active, date: 2025-11-23, tags: [ipc, electron, protocol, communication])
  - [x] 🟩 Update PLAN.md with progress

### ADR Documentation

- [x] 🟩 **Step 6: Create ADR README.md**
  - [x] 🟩 Create `ADR/README.md` with:
    - Overview of ADR structure
    - Index of all ADRs by category
    - When to read which ADRs
    - Link to CLAUDE.md for AI guidance
  - [x] 🟩 Update PLAN.md with progress

### Website Updates (Before Deletion)

- [x] 🟩 **Step 7: Check website references to technical_documents**
  - [x] 🟩 Search for references in website markdown files (`website/**/*.md`)
  - [x] 🟩 Check VitePress config (`.vitepress/config.ts`) for navigation/sidebar entries
  - [x] 🟩 Document all references found:
    - VitePress config: nav item and full sidebar section
    - 3 architecture markdown files with links to STORAGE-FORMAT-DESIGN
  - [x] 🟩 Update PLAN.md with progress

- [x] 🟩 **Step 8: Update website to remove technical_documents references**
  - [x] 🟩 Remove navigation/sidebar entries from VitePress config
  - [x] 🟩 Remove internal links from 3 architecture markdown files
  - [x] 🟩 No note needed (going closed source, not public docs anymore)
  - [x] 🟩 Update PLAN.md with progress

- [x] 🟩 **Step 9: Verify all internal ADR links**
  - [x] 🟩 Check that ADR documents don't have broken internal links to each other
  - [x] 🟩 Fix cross-reference in supplemental.md (STORAGE-FORMAT-DESIGN.md → format-design.md)
  - [x] 🟩 Update PLAN.md with progress

- [x] 🟩 **Step 10: Verify website builds successfully**
  - [x] 🟩 Run `pnpm --filter @notecove/website build`
  - [x] 🟩 Build succeeded (exit code 0)
  - [x] 🟩 No broken links or build errors
  - [x] 🟩 Update PLAN.md with progress

### Cleanup (Safe After Website Verification)

- [x] 🟩 **Step 11: Remove documents from website/technical_documents/**
  - [x] 🟩 Deleted entire `website/technical_documents/` directory
  - [x] 🟩 Includes: tiptap-yjs-compatibility.md, index.md, and all moved documents
  - [x] 🟩 Directory successfully removed
  - [x] 🟩 Update PLAN.md with progress

### CLAUDE.md and Skills Updates

- [x] 🟩 **Step 12: Add ADR section to CLAUDE.md**
  - [x] 🟩 Add "Architecture Decision Records (ADRs)" section after "Plans" section
  - [x] 🟩 Include guidance on:
    - When to read storage ADRs
    - When to read architecture ADRs
    - When to read integration ADRs
    - When to use Explore subagent to determine relevance
    - When NOT to read ADRs (UI-only, simple bugs, test-only)
  - [x] 🟩 Update PLAN.md with progress

- [x] 🟩 **Step 13: Update /feature skill with ADR Context Check**
  - [x] 🟩 Found file: `.claude/commands/feature.md`
  - [x] 🟩 Add "ADR Context Check" section to Phase 1 (Analysis & Questions)
  - [x] 🟩 Add guidance to check ADRs before planning:
    - Storage/CRDT/Sync work → Read `ADR/storage/`
    - Cross-SD operations → Read `ADR/architecture/cross-sd-move-state-machine.md`
    - IPC changes → Read `ADR/integration/ipc-protocol.md`
    - If unsure → Use Explore subagent
    - Note architectural constraints in QUESTIONS file
  - [x] 🟩 Update PLAN.md with progress

### Final Review

- [x] 🟩 **Step 14: Final verification and commit preparation**
  - [x] 🟩 Review all moved files have proper frontmatter ✓
  - [x] 🟩 Review ADR/README.md is comprehensive ✓
  - [x] 🟩 Review CLAUDE.md additions are clear and actionable ✓
  - [x] 🟩 Review /feature skill has ADR context check ✓
  - [x] 🟩 Verify website builds without technical_documents directory ✓
  - [x] 🟩 Update PLAN.md to 100% complete ✓

## Notes

- **Frontmatter format:**

  ```markdown
  ---
  status: active | superseded | deprecated
  date: YYYY-MM-DD
  tags: [tag1, tag2, tag3]
  ---
  ```

- **Git dates to extract:**
  - STORAGE-FORMAT-DESIGN.md: Use date from file (2025-11-22)
  - yjs-sync-architecture.md: 2025-01-24 (from commit)
  - cross-sd-move-state-machine.md: Extract from git log
  - ipc-protocol.md: Extract from git log

- **Tags convention:**
  - Use lowercase
  - Use hyphens for multi-word tags
  - Common tags: storage, crdt, yjs, sync, architecture, state-machine, ipc, electron, protocol, platform, debug

- **Ordering rationale:**
  - Steps 1-6: Set up ADR structure and move all documents
  - Steps 7-10: Update website BEFORE deleting old files (safety)
  - Step 11: Delete old files only after website is verified working
  - Steps 12-13: Update CLAUDE.md and /feature skill
  - Step 14: Final verification
