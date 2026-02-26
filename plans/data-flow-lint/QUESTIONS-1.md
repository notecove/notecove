# Questions - Data Flow Lint

## Relevant Design Documents

- `ADR/architecture/data-flow.md` — the primary document being enforced
- `ADR/Storage_Implementation_Tenets.md` — tenets #5, #8, #9 referenced by data-flow ADR

## Current State

### Desktop (TypeScript/Electron) — Already Compliant

The renderer/main boundary is already clean. No renderer files import from `src/main/`. All communication goes through the IPC preload bridge (`window.electronAPI`). However, there are **no lint rules preventing future violations**.

### iOS (Swift) — Has Violations

iOS Views call `CRDTManager.shared` directly for:

- **Reads** (HIGH severity): `TipTapWebView.swift:724` calls `extractHeadings()` during UI interaction — replays CRDT logs in the hot path
- **Writes** (MEDIUM severity): 40+ call sites across Views call CRDTManager mutators directly (task updates, folder ops, project ops, etc.) rather than going through a service layer

## Questions

### Q1: What's the scope for iOS write operations?

The ADR's core rule is "UI never reads from CRDT." But architecturally, iOS Views also call CRDTManager for _writes_ (e.g., `CRDTManager.shared.togglePinNote()`, `CRDTManager.shared.addCommentThread()`). These are 40+ call sites.

The ADR diagram shows writes flowing: `UI action → Middle Layer → CRDT mutation → DB update`. Currently iOS skips the "Middle Layer" — Views call CRDTManager directly.

Options:

- **A) Lint reads only** — Prevent Views from calling CRDTManager methods that extract/read CRDT state. Write calls stay as-is. This is the minimal interpretation of the ADR.
- **B) Lint reads + writes** — Also enforce that Views don't call CRDTManager directly for writes. This would require introducing a service/bridge layer and refactoring 40+ call sites. Much larger scope.
- **C) Lint reads now, plan writes for later** — Start with reads-only lint, add a `// TODO: data-flow-lint` marker on write calls, and create a follow-up ticket.

B

### Q2: Desktop — should we add preventive lint rules?

Desktop is compliant today but has no rules preventing regression. Options:

- **A) Add ESLint `no-restricted-imports` rule** — Prevent renderer files from importing from `src/main/` paths. Simple, built-in ESLint rule, no new dependencies.
- **B) Add `eslint-plugin-boundaries`** — More sophisticated zone-based import rules. New dependency but more expressive.
- **C) Skip** — Desktop is already clean and the Electron process isolation naturally prevents most violations.

B

### Q3: How to handle legitimate Yjs usage in renderer?

`useNoteSync.ts` and the editor component legitimately use Yjs (`import * as Y from 'yjs'`) in the renderer for collaborative editing (local doc sync via IPC). This is architecturally correct — the editor needs a local Yjs doc, but all persistence/loading goes through IPC.

Should the lint:

- **A) Allow Yjs imports in specific files** (allowlist for editor-related files)
- **B) Allow Yjs imports everywhere in renderer** (Yjs itself isn't the problem, importing from `src/main/` is)
- **C) Ban Yjs in renderer except via eslint-disable comments** (strictest)

Which is the hardest to inadvertently defeat?

### Q4: SwiftLint custom rules are regex-based — is that sufficient?

SwiftLint custom rules use regex matching on source lines. For iOS, we'd write rules like:

```yaml
custom_rules:
  no_crdt_reads_in_views:
    included: 'NoteCove/Views/'
    regex: 'CRDTManager\.shared\.(extractHeadings|getNoteContent|getTaskDescription|loadNote)'
    message: 'Views must not read from CRDT — use DatabaseManager instead (ADR/architecture/data-flow.md)'
    severity: error
```

This is simple but has limitations:

- Can't distinguish read vs write CRDTManager methods by signature analysis
- Must maintain explicit method name lists
- Could have false positives if method names appear in comments/strings

Is regex-based linting acceptable, or do you want something more robust (e.g., a custom Swift lint tool using SourceKit)?

something more robust

### Q5: Should we fix existing violations in this feature branch?

The `TipTapWebView.swift:724` `extractHeadings` call is a real read-from-CRDT violation in the UI hot path. Should we:

- **A) Fix it in this branch** — ensure headings are in the DB and read from there
- **B) Flag it but defer the fix** — the lint will catch it, we fix it separately
- **C) Allow-list it temporarily** — add a lint suppression with a TODO

A

## Verification Strategy

| Strategy    | Tests                                                                     | Status   |
| ----------- | ------------------------------------------------------------------------- | -------- |
| Unit Tests  | Test that lint rules flag known-bad patterns and pass known-good patterns | 🟥 To Do |
| Integration | Run lint on actual codebase, verify expected violations are caught        | 🟥 To Do |
| CI          | Ensure `pnpm lint` includes the new rules (already does via turbo)        | 🟥 To Do |

For iOS (SwiftLint), verification would be running `swiftlint` and checking that violations appear for known-bad patterns.

No website documentation changes needed — this is internal tooling.

Please rebase on main -- I just landed some fixes.
