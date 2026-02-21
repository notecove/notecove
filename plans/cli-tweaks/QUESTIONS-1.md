# Questions - CLI Tweaks (Round 1)

## Issue 1: Slug Display with Colon

Currently, all human-readable output uses `task.slug.short` (e.g., `PROJ-h9x`). The `slug.full` format includes the colon (e.g., `PROJ-h9x:hd6nvwgzn5bx47sbhfhf118`).

**Question 1a**: You want the human output to show the full slug with colon everywhere, right? Currently `slug.short` is used in:

- `task list` (padded to 15 chars)
- `task show` (already shows `slug.full` on the detail line, but `slug.short` for related tasks)
- `task create`
- `task delete`
- `task change`
- `task search`
- `task ready`
- `task comments`
- `slug.ts` resolver (ambiguous match display)

Should ALL of these switch to `slug.full`? The full slug is much longer (~30+ chars) which will affect column alignment in list views.

yes

**Question 1b**: Should `task list` still pad/align slugs? The full slug will be variable length. Maybe just use the full slug without padding?

yes

## Issue 2: Auth Window Not Showing with Project Window Open

**Root cause identified**: In `cli-auth-handler.ts:31`, the code does `BrowserWindow.getAllWindows()[0]` to find a window to send the `cli-auth-request` IPC event to. When a project window is open, it may be `[0]` in the array, and project windows don't handle the `cli-auth-request` event (only the main window's renderer does).

**Fix**: Replace `BrowserWindow.getAllWindows()[0]` with something that reliably finds the main window. The main process already tracks `mainWindow` as a global variable in `index.ts:113`. Options:

1. Pass `mainWindow` reference to the auth handler (cleanest)
2. Iterate all windows and try to find the one with the right type
3. Send the event to ALL windows (the right one will handle it)

**Question 2a**: Option 1 (pass mainWindow reference) seems cleanest. The `handleCLIAuthRequest` function would accept an optional `BrowserWindow` parameter, or we could set it on module-level. Does that sound right, or do you have a preference?

The Autofill errors in the log are unrelated - those are Chromium DevTools protocol warnings that happen with certain Electron versions. Not the cause of this bug.

I'm thinking maybe it makes sense to just pop up a new window altogether.

## Issue 3: State Filtering by Name

Currently, the `--state` flag passes the value directly to the API as `filter.stateId`, and the server does `WHERE t.state_id = ?`. So only exact state IDs work.

**Proposed approach**: On the server side (CLI server handler for GET /cli/tasks), resolve the `state` parameter:

1. First try exact match as state ID
2. If no match, fetch all states for the project and do a case-insensitive name match
3. Support some "mangled" forms - e.g., normalize by lowercasing and removing special chars for comparison

This means "Won't Do", "wont do", "wont-do" would all match the "Won't Do" state.

**Question 3a**: Should the `--type` filter also support name-based lookup? It currently has the same limitation.

yes

**Question 3b**: The same approach could be applied to `--state` in `task search`, `task change`, and `task create`. Should we do all of them in one pass?

yes

## Issue 4: Project Show - List States and Types

Currently `project show` displays just counts: `States: 5`, `Types: 3`.

**Proposed approach**:

- Add a new API endpoint or extend the existing `GET /cli/projects/:slug` to return states and types arrays
- Human output: list each state/type with its ID, name, and color
- JSON output: include the full arrays in the response

**Question 4a**: For the human output, something like:

```
Configuration:
  States:
    kpc7j6s414... Todo          (#4CAF50)
    abc1234567... In Progress   (#2196F3)
    def7890abc... Won't Do      (#9E9E9E)
  Types:
    xyz1234567... Bug           (#F44336)
    uvw7890abc... Feature       (#4CAF50)
```

Or would you prefer a different format? Maybe showing the full ID is too long - show a truncated version?

That format is fine.

## Relevant Design Documents

- `ADR/integration/ipc-protocol.md` - Relevant for issue #2 (IPC messaging to renderer)
- `ADR/testing/unit-tests.md` - Testing strategy for these CLI changes

No storage/CRDT/sync documents are relevant - these are purely CLI/UI changes.

## Verification Strategy

These are all CLI-only changes (no sync, no CRDT, no storage format changes, not UI features in the desktop app, no iOS impact).

**Recommended strategies:**

- **Unit tests** for:
  - State name resolution logic (normalize/match)
  - Slug display format changes (already mocked in CLI tests)
  - Project show output format
- **Integration test** (manual):
  - Auth window with project window open (requires actual Electron app running - hard to automate)

**Feature characteristics:**

- No sync/CRDT: ✓
- No cross-machine: ✓
- No storage format changes: ✓
- Not primarily UI: ✓ (CLI text output)
- No iOS impact: ✓

## Website Documentation Check

The CLI feature page at `website/features/cli.md` may need minor updates if we add state name filtering documentation. This is a minor enhancement, not a new feature - no need to add to the feature list.

Something else that occurs to me is task show --json has a stripped variation of the task description, when it more easily be the native json structure of the "editorContent". Text form should show markdown variation.
