# Questions - Round 3

## Answers Captured from Q2

| Question                    | Answer                                                          |
| --------------------------- | --------------------------------------------------------------- |
| Q3: Yjs in renderer         | **C** — Ban Yjs except via eslint-disable comments              |
| Q6: iOS service layer shape | **C** — Extend existing bridges                                 |
| Q7: iOS lint technology     | User asked for recommendation → **A (SwiftSyntax)** recommended |
| Q8: Scope                   | **Option 2** — Lint + service layer + full refactor, one branch |

## Remaining Questions

### Q9: Confirming SwiftSyntax recommendation

Per my recommendation above: build a small SwiftSyntax-based command-line tool in `tools/swift-lint/` (SPM package). It would:

1. Walk Swift source files in specified directories
2. Parse each file's AST
3. Check rules (starting with: "no CRDTManager references in Views/")
4. Output violations in a standard format

Called from CI via something like: `swift run data-flow-lint packages/ios/NoteCove/Views/`

Does SwiftSyntax sound right, or would you prefer one of the other options?

sounds good

### Q10: Bridge naming for new bridges

We're extending the bridge pattern (Q6=C). Currently we have:

- `NoteEditorBridge` — handles TipTap editor ↔ Swift communication
- `SharedUtilitiesBridge` — utility functions (tag extraction, folder paths, etc.)

For the new bridges to absorb CRDTManager calls from Views, proposed names:

- `NoteDataBridge` — note CRUD, pin, move, duplicate
- `TaskDataBridge` — task CRUD, status, comments, relationships
- `FolderDataBridge` — folder CRUD, move, delete
- `ProjectDataBridge` — project CRUD, purge, restore
- `BoardDataBridge` — board/kanban operations

Or would you prefer different naming/grouping?

That sounds good

### Q11: What about DatabaseManager in Views?

The ADR says "UI reads from DB." Currently iOS Views call `DatabaseManager.shared` directly for reads (e.g., `DatabaseManager.shared.getHeadingsForNote()`). This is architecturally correct per the ADR — the DB _is_ the read layer.

But if we're introducing bridges for writes, should reads also go through bridges for consistency? Or keep DatabaseManager reads in Views since that's what the ADR prescribes?

- **A) Keep DatabaseManager reads in Views** — matches ADR exactly ("UI reads from DB")
- **B) Route reads through bridges too** — consistent pattern but adds indirection the ADR doesn't require

I don't have a strong opinion here and this seems easy to change later, so A seems good here.
