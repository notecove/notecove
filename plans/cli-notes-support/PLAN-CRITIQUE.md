# Plan Critique - Staff Engineer Review

## Overview

This document provides a critical review of the CLI notes support implementation plan, evaluating ordering, feedback loops, risks, and missing items.

---

## Ordering Analysis

### Phase 9.1: Basic Note Commands

**Current Order:**

1. Extend CLI Authorization Structure
2. Add Note Endpoints to CLI Server
3. Extend CLI API Client
4. Implement Note CLI Commands
5. Unit Tests
6. Integration Tests

**Issues:**

✅ **No ordering problems** - Dependencies flow correctly (auth → endpoints → client → commands → tests)

**Optimization opportunity:**

- Could start testing endpoints with curl/Postman before CLI commands are built
- Faster feedback: Build endpoints → test manually → build client/commands

**Recommendation:** Add explicit task for manual endpoint testing after step 2:

```
2. Add Note Endpoints to CLI Server
2a. Manual endpoint testing with curl (smoke test)
3. Extend CLI API Client
```

---

### Phase 9.2: Search and Advanced Features

**Current Order:**

1. Unified Search Endpoint
2. Search CLI Command
3. Open in Desktop App
4. External Editor Support
5. Tests

**Issues:**

⚠️ **"Open in Desktop App" has hidden dependencies**

The plan says: "Add endpoint: POST /cli/open" and "Implement window focus and navigation logic"

**Questions:**

- Does window management infrastructure exist in desktop app?
- Can we programmatically focus windows and navigate to notes?
- Is there existing code to scroll to sections/headings?

**Risk:** This could be more complex than anticipated if window management doesn't exist.

**Recommendation:** Add discovery task at start of this phase:

```
3. Open in Desktop App
   3a. Verify window management capabilities exist
   3b. Check if section scrolling is implemented
   3c. Add POST /cli/open endpoint
   3d. Implement focus/navigate if needed
```

⚠️ **External Editor is complex enough to be its own sub-phase**

External editor involves:

- Finding $EDITOR (platform-specific)
- Temp file management
- Editor process lifecycle
- Detecting changes
- Handling editor failures

**Recommendation:** Consider making this Phase 9.2b or even deferring to Phase 9.6.

---

### Phase 9.3: Folder Commands

**Current Order:**

1. Folder Endpoints
2. Folder API Client Methods
3. Folder CLI Commands
4. Tests

**Issues:**

✅ **No ordering problems**

**Optimization:**
Tree rendering could be tested early with mock data before full integration.

**Recommendation:** Add task for tree rendering utility testing:

```
3. Folder CLI Commands
   3a. Implement tree rendering utility
   3b. Test tree rendering with mock folder data
   3c. Implement folder list command (use tree utility)
```

---

### Phase 9.4: Agent Documentation

**Current Order:**

1. Documentation Generator
2. Documentation Content
3. Tests

**Issues:**

✅ **No ordering problems**

**Note:** This phase is completely independent and could be done in parallel with other phases.

---

### Phase 9.5: Properties and Metadata

**Current Order:**

1. Define Metadata Types
2. CLI Endpoints for Metadata
3. CLI Commands for Metadata
4. Desktop UI for Labels
5. Desktop UI for Custom Fields
6. iOS UI for Labels and Custom Fields
7. Tests

**Issues:**

🚨 **MAJOR: Database migrations missing from plan**

The plan defines types and tables but doesn't mention creating migrations. This must happen BEFORE endpoints.

**Correct order should be:**

```
1. Define Metadata Types
2. Create database migrations (labels, custom_fields tables)
3. Test migrations (up and down)
4. CLI Endpoints for Metadata
5. CLI Commands for Metadata
6. Desktop UI for Labels
7. Desktop UI for Custom Fields
8. iOS UI for Labels and Custom Fields
9. Tests
```

⚠️ **This phase is very large**

Phase 9.5 includes:

- New database schema (2 tables: labels, custom_fields)
- 9 new CLI endpoints (tags, labels, fields)
- 9 new CLI commands
- 2 Desktop UI components
- 2 iOS UI components
- All corresponding tests

**Recommendation:** Split into two phases:

- **Phase 9.5a:** Labels and Custom Fields (CLI only)
- **Phase 9.5b:** Desktop and iOS UI for Labels/Fields

Or even defer UI to a separate feature.

---

## Feedback Loop Analysis

### Current Feedback Loops

**Phase 9.1:**

- Write endpoints → Write tests → See results
- **First interactive test:** After CLI commands are done

**Optimization:** Could test endpoints with curl immediately after writing them.

### Improved Feedback Loop

**Proposed approach:**

1. **Endpoint implementation** → Manual curl test (immediate feedback)
2. **Client implementation** → Unit test client methods
3. **CLI commands** → Interactive CLI testing
4. **E2E tests** → Full integration verification

**Tools needed for fast feedback:**

- Sample curl commands for each endpoint (add to plan)
- Script to set up test data
- Debug logging in CLI server

**Recommendation:** Add "Development Tools" section to plan:

```
## Development Tools (Build Early)

### CLI Server Debug Mode
- Add --verbose flag to CLI server
- Log all incoming requests
- Log CRDT operations
- Log database queries

### Test Data Scripts
- Script to create sample notes/folders
- Script to populate test content
- Script to reset test environment

### Curl Test Collection
- Sample curl commands for all endpoints
- Can be used before CLI is built
```

---

## Debug Tools Analysis

### What Could Go Wrong?

1. **CRDT sync fails** - Note created via CLI doesn't sync
2. **Content format conversion fails** - Markdown → ProseMirror breaks
3. **Auth fails** - CLI can't authenticate to server
4. **Search fails** - FTS5 index issues
5. **Window focus fails** - Desktop doesn't come to foreground

### Debug Tools Needed

**Missing from plan:**

1. **CLI Debug Command**

   ```bash
   notecove debug
   # Shows:
   # - Connection status
   # - Auth status (secret present, valid?)
   # - Server version
   # - Instance status
   ```

2. **Verbose Logging**

   ```bash
   notecove --verbose note list
   # Shows:
   # - HTTP request/response
   # - API errors
   # - Timing information
   ```

3. **CRDT Inspection** (for development)
   ```bash
   notecove debug crdt <note-id>
   # Shows:
   # - Y.Doc structure
   # - Metadata values
   # - Content structure
   # - Relationships
   ```

**Recommendation:** Add Phase 9.0 (Debug Infrastructure):

```
## Phase 9.0: Debug Infrastructure

1. Add --verbose flag to CLI
2. Add debug command to show connection/auth status
3. Add request/response logging
4. Add CRDT inspection endpoint (development only)
5. Create test data population script
```

---

## Missing Items

### 1. Database Migrations

**Missing:** Explicit migration creation and testing for:

- `labels` table
- `note_labels` table
- `custom_fields` table

**Impact:** HIGH - Can't implement Phase 9.5 without migrations

**Recommendation:** Add to Phase 9.5:

```
9.5.1: Define Metadata Types
9.5.2: Create and Test Database Migrations
  - Create migration for labels table
  - Create migration for note_labels table
  - Create migration for custom_fields table
  - Test migration up
  - Test migration down (rollback)
  - Test migration on existing database
9.5.3: CLI Endpoints for Metadata
...
```

### 2. Backwards Compatibility

**Missing:** What happens when:

- Old CLI client talks to new server (with labels)?
- New CLI client talks to old server (without labels)?

**Impact:** MEDIUM - Could cause errors or confusion

**Recommendation:** Add to plan:

```
## Backwards Compatibility

- Server should return 404 for unsupported endpoints (graceful degradation)
- CLI should check server version before using new endpoints?
- Or: Accept that CLI and server must be in sync (document requirement)
```

### 3. Performance Considerations

**Missing:** What if user has:

- 10,000+ notes?
- 1,000+ folders?
- Deep folder nesting (10+ levels)?

**Impact:** MEDIUM - Could cause slow CLI performance

**Recommendation:** Add to plan:

```
## Performance Considerations

- Implement pagination for note list (offset/limit)
- Add max depth limit for folder tree rendering
- Add timeout for search operations
- Test with large datasets (add to VERIFICATION.md)
```

### 4. Error Recovery

**Missing:** What if:

- CRDT write succeeds but SQLite update fails?
- Network connection drops mid-operation?
- External editor process crashes?

**Impact:** MEDIUM - Could lead to inconsistent state

**Recommendation:** Add to plan:

```
## Error Recovery

- Ensure CRDT + SQLite updates are transactional where possible
- Document expected behavior on failure
- Add retry logic for network operations?
- External editor: detect crash and ask user what to do
```

### 5. Security Audit

**Missing:** Security review of:

- Folder access control (even though deferred, structure should be secure)
- CLI authorization token storage
- Temp file handling for external editor (could leak content)

**Impact:** HIGH (security)

**Recommendation:** Add to plan:

```
## Security Review

- Audit temp file permissions for external editor
- Verify .notecove file permissions (should be user-only)
- Review CLI auth token storage
- Consider: Should we support revocation of CLI auth?
```

### 6. Window Management Verification

**Missing:** Explicit verification that desktop app has the necessary window management APIs.

**Required capabilities:**

- Bring window to foreground
- Navigate to specific note
- Scroll to section/heading
- Scroll to line number

**Impact:** HIGH - Core feature of Phase 9.2

**Recommendation:** Add discovery task:

```
## Phase 9.2.0: Window Management Discovery

- [ ] Verify window focus API exists
- [ ] Verify note navigation API exists
- [ ] Verify section scrolling capability exists
- [ ] Document required changes if any
```

---

## Risk Assessment

### High Risk Items

| Risk                                | Impact                      | Likelihood | Mitigation                             |
| ----------------------------------- | --------------------------- | ---------- | -------------------------------------- |
| **Phase 9.5 too large**             | Delays entire feature       | High       | Split into sub-phases or defer UI      |
| **Database migration failure**      | Corrupts user data          | Low        | Thorough testing, migration rollback   |
| **External editor temp file leak**  | Security issue              | Medium     | Strict permissions, cleanup on exit    |
| **Window management doesn't exist** | Can't implement open-in-app | Medium     | Discovery task first                   |
| **CRDT sync breaks**                | Notes don't sync            | Low        | Proof-of-life test, use existing infra |

### Medium Risk Items

| Risk                               | Impact          | Likelihood | Mitigation                              |
| ---------------------------------- | --------------- | ---------- | --------------------------------------- |
| **Performance with 10k+ notes**    | Slow CLI        | Medium     | Pagination, testing with large datasets |
| **Content format conversion bugs** | Garbled content | Medium     | Comprehensive test cases                |
| **Search index issues**            | Wrong results   | Low        | Test FTS5 behavior, existing infra      |
| **Tree rendering edge cases**      | Broken display  | Low        | Test with deep/wide trees               |

### Low Risk Items

| Risk                         | Impact          | Likelihood | Mitigation          |
| ---------------------------- | --------------- | ---------- | ------------------- |
| **Basic CRUD bugs**          | Wrong data      | Low        | Standard testing    |
| **CLI output formatting**    | Poor UX         | Medium     | Manual verification |
| **Documentation incomplete** | Agents confused | Low        | Review by user      |

### Risk Mitigation Strategies

**For High-Risk Phase 9.5:**

Option 1: **Split into smaller phases**

```
Phase 9.5a: Labels (CLI + DB)
Phase 9.5b: Custom Fields (CLI + DB)
Phase 9.6: Desktop UI for Labels/Fields
Phase 9.7: iOS UI for Labels/Fields
```

Option 2: **Defer UI to separate feature**

```
Phase 9.5: Labels and Fields (CLI only)
Future: Desktop UI for metadata
Future: iOS UI for metadata
```

Option 3: **Make UI optional**

```
Phase 9.5: Labels and Fields (required: CLI, optional: UI)
- Mark UI tasks as "nice to have"
- Can ship without UI if time-constrained
```

**Recommendation:** Choose Option 2 - Defer UI to separate feature. Agents only need CLI anyway.

---

## Additional Tests to Consider

Beyond what's in VERIFICATION.md:

### Performance Tests

```
- [ ] Test note list with 10,000+ notes
- [ ] Test search with 10,000+ notes
- [ ] Test folder tree with 100+ folders
- [ ] Test folder tree with 10+ nesting levels
- [ ] Measure CLI command latency (<100ms for simple operations?)
```

### Edge Case Tests

```
- [ ] Note with empty content
- [ ] Note with very long title (>1000 chars)
- [ ] Note with special characters in title
- [ ] Folder with very long name
- [ ] Folder with special characters in name
- [ ] Deeply nested folders (10+ levels)
- [ ] Folder with 1000+ child folders
- [ ] External editor not found ($EDITOR not set)
- [ ] External editor crashes
- [ ] External editor doesn't save changes
- [ ] Search with special characters
- [ ] Search with empty query
```

### Concurrent Operation Tests

```
- [ ] Two CLI instances create notes simultaneously
- [ ] CLI creates note while desktop edits it
- [ ] CLI deletes note while desktop has it open
- [ ] Multiple folder operations in parallel
```

### Sync Edge Cases

```
- [ ] Note created via CLI with network down (should queue?)
- [ ] Note edited via CLI then immediately via desktop
- [ ] Conflict resolution if both edit same note
```

---

## Recommended Plan Changes

### 1. Add Phase 9.0: Debug Infrastructure

**Priority:** HIGH
**Reason:** Need debugging tools from the start

```markdown
## Phase 9.0: Debug Infrastructure

**Status:** 🟥 To Do
**Focus:** Tools for development and troubleshooting

### 9.0.1: CLI Debug Command

- [ ] 🟥 Add `notecove debug` command
- [ ] 🟥 Show connection status
- [ ] 🟥 Show auth status
- [ ] 🟥 Show server version
- [ ] 🟥 Show instance info

### 9.0.2: Verbose Logging

- [ ] 🟥 Add --verbose global flag
- [ ] 🟥 Log HTTP requests/responses
- [ ] 🟥 Log timing information
- [ ] 🟥 Log errors with stack traces

### 9.0.3: Test Data Scripts

- [ ] 🟥 Script to create sample notes
- [ ] 🟥 Script to create sample folders
- [ ] 🟥 Script to reset test environment
```

### 2. Add Discovery Task to Phase 9.2

**Priority:** HIGH
**Reason:** Need to verify window management exists

```markdown
### 9.2.0: Window Management Discovery

- [ ] 🟥 Verify window focus API exists in desktop app
- [ ] 🟥 Verify note navigation API exists
- [ ] 🟥 Verify section scrolling exists
- [ ] 🟥 Document any required changes
- [ ] 🟥 Update PLAN.md with findings
```

### 3. Split Phase 9.5

**Priority:** MEDIUM
**Reason:** Phase is too large, UI can be deferred

```markdown
## Phase 9.5: Labels and Custom Fields (CLI Only)

**Status:** 🟥 To Do
**Focus:** Metadata management via CLI (defer UI to future feature)

### 9.5.1: Define Metadata Types

... (existing tasks)

### 9.5.2: Database Migrations

- [ ] 🟥 Create migration for labels table
- [ ] 🟥 Create migration for note_labels table
- [ ] 🟥 Create migration for custom_fields table
- [ ] 🟥 Write migration up
- [ ] 🟥 Write migration down
- [ ] 🟥 Test migrations

### 9.5.3: CLI Endpoints for Metadata

... (existing tasks)

### 9.5.4: CLI Commands for Metadata

... (existing tasks)

### 9.5.5: Tests

... (existing tasks)

**DEFERRED to future feature:**

- Desktop UI for labels
- Desktop UI for custom fields
- iOS UI for labels and fields
```

### 4. Add Performance Testing

**Priority:** LOW
**Reason:** Should verify but not blocking

Add to VERIFICATION.md:

```markdown
### Performance Tests (Optional but Recommended)

- [ ] Test with 10,000+ notes
- [ ] Test with 1,000+ folders
- [ ] Test with deep nesting (10+ levels)
- [ ] Measure latency of common operations
```

### 5. Add Security Review

**Priority:** MEDIUM
**Reason:** External editor temp files are a security risk

```markdown
## Security Review

- [ ] 🟥 Audit temp file permissions for external editor
- [ ] 🟥 Verify .notecove file is user-only readable
- [ ] 🟥 Review CLI auth token storage
- [ ] 🟥 Consider CLI auth revocation mechanism
```

---

## Critical Path Analysis

### Dependencies

```
Phase 9.0 (Debug)
    ↓
Phase 9.1 (Basic Notes) ← Required for all other phases
    ↓
    ├─→ Phase 9.2 (Search/Advanced) ← Can start after 9.1
    ├─→ Phase 9.3 (Folders) ← Can start after 9.1
    ├─→ Phase 9.4 (Docs) ← Can start anytime (independent)
    └─→ Phase 9.5 (Metadata) ← Can start after 9.1
```

**Critical path:** 9.0 → 9.1 → (any other phase)

**Parallelizable work:**

- Phase 9.4 can be done anytime
- Phases 9.2, 9.3, 9.5 can be done in parallel after 9.1

**Recommendation:** Focus on 9.0 and 9.1 first. These unlock everything else.

---

## Final Recommendations

### Must Do

1. ✅ **Add Phase 9.0 for debug infrastructure**
2. ✅ **Add discovery task for window management (Phase 9.2.0)**
3. ✅ **Add database migration tasks to Phase 9.5**
4. ✅ **Add security review checklist**

### Should Do

5. ⚠️ **Split Phase 9.5** - Defer UI to future feature
6. ⚠️ **Add manual endpoint testing** - Faster feedback loop
7. ⚠️ **Add performance tests** - Catch slow operations early

### Could Do

8. ⚪ **Consider external editor as separate phase** - It's complex enough
9. ⚪ **Add backwards compatibility section** - Nice to have
10. ⚪ **Add error recovery section** - Good practice

---

## Updated Phase Order

**Proposed order:**

```
Phase 9.0: Debug Infrastructure (NEW)
Phase 9.1: Basic Note Commands
Phase 9.2: Search and Advanced Features (with discovery task)
Phase 9.3: Folder Commands
Phase 9.4: Agent Documentation (can parallelize)
Phase 9.5: Labels and Custom Fields - CLI Only (UI deferred)

Bug Fixes (as discovered)
Security Review (before completion)
```

**Reasoning:**

- Debug tools first (helps with all phases)
- Basic notes next (critical path)
- Other phases can parallelize
- UI deferred to keep scope manageable
- Security review before shipping

---

## Conclusion

The plan is fundamentally sound but needs:

1. **Debug infrastructure added first** (Phase 9.0)
2. **Window management discovery** before implementing open-in-app
3. **Database migrations** added explicitly to Phase 9.5
4. **UI deferred** to make Phase 9.5 manageable
5. **Security review** added to completion checklist

With these changes, the plan will be:

- **More testable** (debug tools from start)
- **Lower risk** (verify assumptions early, defer UI)
- **Better scoped** (realistic for single feature)
- **More secure** (explicit security review)

**Overall assessment:** Plan is viable with recommended changes. Ready to proceed to implementation after updates.
