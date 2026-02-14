# Verification Strategy

## Overview

This document outlines the testing and verification approach for CLI notes support. The strategy emphasizes automation while acknowledging areas that require manual verification.

---

## Automated Testing

### Unit Tests

| Component                | Tests                                                  | Location                                                       | Status   |
| ------------------------ | ------------------------------------------------------ | -------------------------------------------------------------- | -------- |
| **Note Commands**        | Command parsing, validation, output formatting         | `packages/cli/src/commands/note/__tests__/`                    | 🟥 To Do |
| **Folder Commands**      | Command parsing, tree rendering, validation            | `packages/cli/src/commands/folder/__tests__/`                  | 🟥 To Do |
| **Search Command**       | Query parsing, type filtering, output formatting       | `packages/cli/src/commands/__tests__/search.test.ts`           | 🟥 To Do |
| **API Client - Notes**   | listNotes, getNote, createNote, updateNote, deleteNote | `packages/cli/src/client/__tests__/api-client-notes.test.ts`   | 🟥 To Do |
| **API Client - Folders** | listFolders, getFolder, createFolder, deleteFolder     | `packages/cli/src/client/__tests__/api-client-folders.test.ts` | 🟥 To Do |
| **API Client - Search**  | searchAll method                                       | `packages/cli/src/client/__tests__/api-client-search.test.ts`  | 🟥 To Do |
| **Docs Generator**       | Markdown generation, section completeness              | `packages/cli/src/commands/__tests__/docs.test.ts`             | 🟥 To Do |
| **Metadata Commands**    | Tag, label, custom field operations                    | `packages/cli/src/commands/__tests__/metadata.test.ts`         | 🟥 To Do |

### Integration Tests

| Test Suite                | Coverage                                             | Location                                                                    | Status   |
| ------------------------- | ---------------------------------------------------- | --------------------------------------------------------------------------- | -------- |
| **CLI Server - Notes**    | Full CLI → Server → Repository → CRDT flow for notes | `packages/desktop/src/main/cli-server/__tests__/note-endpoints.test.ts`     | 🟥 To Do |
| **CLI Server - Folders**  | Full flow for folder operations                      | `packages/desktop/src/main/cli-server/__tests__/folder-endpoints.test.ts`   | 🟥 To Do |
| **CLI Server - Search**   | Unified search across notes and tasks                | `packages/desktop/src/main/cli-server/__tests__/search-endpoint.test.ts`    | 🟥 To Do |
| **CLI Server - Open**     | Open in app endpoint                                 | `packages/desktop/src/main/cli-server/__tests__/open-endpoint.test.ts`      | 🟥 To Do |
| **CLI Server - Metadata** | Tag, label, custom field endpoints                   | `packages/desktop/src/main/cli-server/__tests__/metadata-endpoints.test.ts` | 🟥 To Do |
| **Content Formats**       | Text, markdown, ProseMirror JSON conversions         | `packages/desktop/src/main/cli-server/__tests__/content-formats.test.ts`    | 🟥 To Do |
| **Append Operations**     | Content append vs replace                            | `packages/desktop/src/main/cli-server/__tests__/append.test.ts`             | 🟥 To Do |
| **Concurrent Operations** | Multiple CLI operations in parallel                  | `packages/desktop/src/main/cli-server/__tests__/concurrent.test.ts`         | 🟥 To Do |

### E2E Tests (Playwright)

| Test                    | Scenario                                                 | Location                                         | Status   |
| ----------------------- | -------------------------------------------------------- | ------------------------------------------------ | -------- |
| **CLI to Desktop Sync** | Create note via CLI → verify in desktop UI               | `packages/desktop/e2e/cli-note-sync.spec.ts`     | 🟥 To Do |
| **Desktop to CLI Sync** | Create note in desktop → verify via CLI                  | `packages/desktop/e2e/desktop-to-cli.spec.ts`    | 🟥 To Do |
| **Open in App**         | CLI opens note → desktop navigates and focuses           | `packages/desktop/e2e/cli-open.spec.ts`          | 🟥 To Do |
| **Section Targeting**   | CLI opens note with section → desktop scrolls to section | `packages/desktop/e2e/section-targeting.spec.ts` | 🟥 To Do |
| **Label UI**            | CLI creates label → desktop shows label in UI            | `packages/desktop/e2e/label-ui.spec.ts`          | 🟥 To Do |
| **Custom Field UI**     | CLI sets custom field → desktop shows in properties      | `packages/desktop/e2e/custom-field-ui.spec.ts`   | 🟥 To Do |

### Cross-Instance Sync Test (Proof of Life)

| Test              | Purpose                                                | Location                                | Status   |
| ----------------- | ------------------------------------------------------ | --------------------------------------- | -------- |
| **CLI Note Sync** | Note created via CLI in instance A syncs to instance B | `packages/desktop/e2e/cli-sync.spec.ts` | 🟥 To Do |

**Rationale:** Just one test for "proof of life" since CLI uses normal sync infrastructure.

---

## Manual Verification

### Items that Cannot Be Automated

| Item                       | Why Manual?                                            | Verification Steps                                                                                                                                         | Status   |
| -------------------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| **Terminal Output Colors** | Visual verification of colored output in real terminal | 1. Run commands in terminal<br>2. Verify cyan IDs, dim metadata<br>3. Test in light/dark terminal themes                                                   | 🟥 To Do |
| **Tree View Rendering**    | Visual correctness of ASCII tree                       | 1. Run `folder list --tree`<br>2. Verify tree lines connect properly<br>3. Test with deeply nested folders                                                 | 🟥 To Do |
| **External Editor Flow**   | Integration with system $EDITOR                        | 1. Set EDITOR=vim/nano/code<br>2. Run `note editor <id>`<br>3. Verify editor opens with content<br>4. Make changes and save<br>5. Verify changes persisted | 🟥 To Do |
| **Error Messages**         | Clarity and helpfulness of errors                      | 1. Test common error scenarios<br>2. Verify error messages guide user<br>3. Check error codes are correct                                                  | 🟥 To Do |
| **Dark Mode Auth Popup**   | Verify text is readable after fix                      | 1. Switch desktop to dark mode<br>2. Run `notecove init`<br>3. Verify text contrast in auth dialog                                                         | 🟥 To Do |
| **Desktop Window Focus**   | CLI open brings window to foreground                   | 1. Run `notecove open <id>`<br>2. Verify desktop window comes to front<br>3. Verify note is displayed                                                      | 🟥 To Do |

---

## Test Coverage Goals

### Code Coverage Targets

- **CLI Commands:** 90%+ coverage (unit tests)
- **API Client:** 95%+ coverage (unit tests)
- **CLI Server Endpoints:** 95%+ coverage (integration tests)
- **UI Components:** 80%+ coverage (component tests + E2E)

### Functional Coverage

**Must Have (Phase 9.1-9.3):**

- ✅ All CRUD operations for notes
- ✅ All CRUD operations for folders
- ✅ Content format conversions
- ✅ Append vs replace operations
- ✅ Search across notes and tasks
- ✅ Open in app functionality
- ✅ isTask=false filtering

**Should Have (Phase 9.4-9.5):**

- ✅ Agent documentation generation
- ✅ Tag operations
- ✅ Label operations
- ✅ Custom field operations
- ✅ UI integration for labels/fields

**Could Have (Nice to Have):**

- ⚪ Performance benchmarks for large note sets
- ⚪ Stress testing concurrent operations
- ⚪ Memory leak detection in long-running CLI

---

## Test Execution Strategy

### During Development

For each sub-phase:

1. **Write failing tests first** (TDD approach)
2. **Implement feature** to make tests pass
3. **Run targeted tests** for feature being developed
4. **Fix any failures** before moving to next task

### Before Commits

Before each commit:

```bash
# Run all checks
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test

# If CLI-specific changes
cd packages/cli && pnpm test
```

### Phase Completion

Before marking a phase complete:

1. **Run full test suite** (unit + integration)
2. **Run E2E tests** for features in that phase
3. **Manual verification** of items in checklist
4. **Update PLAN.md** with phase status

### Before Final Completion

Before marking entire feature complete:

1. **Run full CI suite**
2. **All E2E tests pass**
3. **Manual verification checklist complete**
4. **Cross-instance sync test passes**
5. **User acceptance** of feature

---

## Test Data Setup

### Test Fixtures

Create realistic test data:

**Notes:**

- Short notes (< 100 chars)
- Medium notes (100-1000 chars)
- Long notes (> 1000 chars)
- Notes with various content formats (text, markdown, prosemirror)

**Folders:**

- Flat structure (all root-level)
- Nested structure (3-4 levels deep)
- Empty folders
- Folders with mixed content (notes + tasks)

**Tasks:**

- Tasks in various states
- Tasks with blockers
- Tasks with comments

**Tags/Labels:**

- Multiple tags per note
- Notes without tags
- Duplicate tag handling

### Test Helpers

**Utilities to create:**

- `createTestNote(title, content, format)`
- `createTestFolder(name, parentId?)`
- `createTestTask(title, projectSlug)`
- `createTestLabel(name, color)`
- `setupTestHierarchy()` - Creates realistic folder/note structure

---

## Regression Testing

### Areas to Watch

Monitor these areas for regressions:

1. **Existing Task Commands**
   - Verify task commands still work after note implementation
   - Ensure task/note distinction is maintained

2. **Search Performance**
   - Unified search shouldn't slow down existing task search
   - FTS5 index updates correctly

3. **CRDT Sync**
   - Note creation via CLI syncs same as desktop
   - No corruption of existing sync mechanisms

4. **Database Migrations**
   - New tables don't interfere with existing schema
   - Migrations are idempotent

---

## Verification Checklist

Before marking feature complete:

### Phase 9.1 - Basic Note Commands

- [ ] `note list` command tested (unit + integration)
- [ ] `note show` command tested (includes content by default)
- [ ] `note create` command tested (all content formats)
- [ ] `note edit` command tested (update and append)
- [ ] `note delete` command tested (with confirmation)
- [ ] isTask=false filtering verified
- [ ] All endpoints return correct HTTP status codes
- [ ] Error handling tested (not found, validation errors)

### Phase 9.2 - Search and Advanced Features

- [ ] Unified search tested (notes, tasks, all)
- [ ] Search type filtering works
- [ ] Search result snippets are accurate
- [ ] Open in app endpoint tested
- [ ] Section targeting verified
- [ ] Line targeting verified
- [ ] External editor flow tested (mocked)
- [ ] Window focus behavior verified (manual)

### Phase 9.3 - Folder Commands

- [ ] `folder list` command tested (normal and tree)
- [ ] `folder show` command tested
- [ ] `folder create` command tested
- [ ] `folder rename` command tested
- [ ] `folder delete` command tested (empty and recursive)
- [ ] Tree rendering verified (manual)
- [ ] Error handling tested (delete non-empty without recursive)

### Phase 9.4 - Agent Documentation

- [ ] `docs` command generates valid markdown
- [ ] All sections present (overview, setup, operations, workflows)
- [ ] Code examples are syntactically valid
- [ ] --output flag works
- [ ] Documentation is accurate and helpful

### Phase 9.5 - Properties and Metadata

- [ ] Tag operations tested (add, remove, list)
- [ ] Label operations tested (create, assign, remove)
- [ ] Custom field operations tested (set, get, delete, types)
- [ ] Desktop UI for labels tested
- [ ] Desktop UI for custom fields tested
- [ ] iOS UI for labels tested
- [ ] iOS UI for custom fields tested

### Bug Fixes

- [ ] Dark mode auth popup text is readable (manual)

### Cross-Cutting

- [ ] CI passes (format, lint, typecheck, test)
- [ ] E2E tests pass
- [ ] Cross-instance sync test passes
- [ ] No regressions in existing task commands
- [ ] Performance is acceptable (manual assessment)
- [ ] Memory usage is reasonable (manual assessment)

---

## Continuous Monitoring

After release:

1. **Monitor error logs** for CLI-related errors
2. **Track CLI usage metrics** (if analytics implemented)
3. **Gather user feedback** on CLI usability
4. **Watch for sync issues** related to CLI-created content

---

## Test Automation Tools

**Unit Testing:**

- Jest for TypeScript/JavaScript tests
- ts-jest for TypeScript support

**E2E Testing:**

- Playwright for desktop app testing
- XCTest for iOS UI testing

**Mocking:**

- jest.mock for module mocking
- Mock filesystem for editor tests
- Mock EDITOR environment variable

**Assertions:**

- Jest matchers
- Custom matchers for CLI output formatting
- Snapshot testing for documentation output

---

## Success Criteria

The feature is ready for release when:

1. ✅ **All automated tests pass** (unit + integration + E2E)
2. ✅ **Manual verification complete** (all items checked)
3. ✅ **CI passes** without failures
4. ✅ **No critical bugs** identified
5. ✅ **User acceptance** obtained
6. ✅ **Documentation** complete and accurate
7. ✅ **Performance** is acceptable
8. ✅ **No regressions** in existing functionality
