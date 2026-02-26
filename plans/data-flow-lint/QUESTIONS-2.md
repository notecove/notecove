# Questions - Round 2

## Answers Captured from Q1

| Question                    | Answer                                                                         |
| --------------------------- | ------------------------------------------------------------------------------ |
| Q1: iOS write scope         | **B** — Lint reads + writes. Introduce service layer, refactor 40+ call sites. |
| Q2: Desktop rules           | **B** — Use `eslint-plugin-boundaries`                                         |
| Q3: Yjs in renderer         | User asked: "Which is hardest to inadvertently defeat?" (answered below)       |
| Q4: SwiftLint regex         | "Something more robust" than regex                                             |
| Q5: Fix existing violations | **A** — Fix `extractHeadings` in this branch                                   |

## Answering Q3: Which Yjs approach is hardest to defeat?

**C (ban + eslint-disable)** is technically hardest to defeat — every use requires an explicit opt-in comment that's visible in code review.

However, I'd recommend **B (allow Yjs everywhere)** with `eslint-plugin-boundaries` zones instead. Here's why:

Yjs itself isn't the boundary violation — `import * as Y from 'yjs'` imports a third-party npm package, not our internal CRDT layer. The actual violation is importing from `src/main/` (our CRDTManager, database, etc.). With `eslint-plugin-boundaries`, we define zones:

- Zone `renderer` = `src/renderer/**`
- Zone `main` = `src/main/**`
- Rule: `renderer` cannot import from `main` (except type-only imports)

This catches the real violation (reaching into main process code) without flagging legitimate Yjs usage. Yjs in the renderer is architecturally correct — the editor needs a local Yjs document; it just can't import our CRDTManager to persist it.

**If you still want to restrict Yjs in the renderer**, option A (allowlist) works well with boundaries — we'd add a secondary rule that only specific editor files can import `yjs`. This prevents someone from grabbing Yjs to "just quickly decode a CRDT" in a random component.

Let's go with C

## New Questions

### Q6: iOS service layer — what shape?

Since you chose B (lint reads + writes), we need a service layer that Views call instead of CRDTManager directly. The 40+ call sites need to be rerouted. Options:

- **A) Single `DataService` class** — One service that wraps all CRDTManager + DatabaseManager calls. Views call `DataService.shared.togglePinNote()` etc. Simple but could become a god object.
- **B) Domain-specific services** — `NoteService`, `TaskService`, `FolderService`, `ProjectService`, etc. Each wraps the relevant CRDTManager + DatabaseManager calls. More modular, mirrors the desktop handler structure.
- **C) Extend existing bridges** — We already have `NoteEditorBridge` and `SharedUtilitiesBridge`. Extend these or create new bridges for task/folder/project ops.

A sounds tempting, but it'll turn into a god class and be huge. How about C

### Q7: iOS lint tool — what technology?

You want something more robust than regex. Options:

- **A) SwiftSyntax-based tool** — Uses Apple's official AST parser. Most accurate, can analyze call expressions precisely. Requires building a Swift executable (Swift Package Manager). Could be in `tools/` directory.
- **B) Tree-sitter script** — Use tree-sitter's Swift grammar from a Node.js script. Integrates with existing JS tooling. Less Swift-idiomatic but still AST-based.
- **C) Simple token/grep script with structural awareness** — A Node.js or shell script that's smarter than raw regex: handles comments, strings, multi-line expressions. Not full AST but covers 95% of cases. Much simpler to build and maintain.
- **D) Swift module boundaries** — Restructure iOS code into separate Swift modules (frameworks). CRDTManager in one module, Views in another. Swift's access control prevents the import entirely at compile time. Most robust (compiler-enforced!) but requires significant Xcode project restructuring.

Note: If we go with Q1=B (ban ALL CRDTManager from Views), the lint is actually simpler than distinguishing read vs write methods — we just detect any `CRDTManager` reference in View files.

what do you recommend?

### Q8: Scope of refactoring in this feature branch?

This feature could be split into:

1. **Lint tooling only** — Build the lint rules, see what they catch, but don't fix violations (except the Q5 extractHeadings fix)
2. **Lint + service layer + full refactor** — Build everything, refactor all 40+ call sites, pass lint clean

Option 2 is substantially more work. Should this all be one feature branch, or should we:

- Branch 1: Lint rules + extractHeadings fix
- Branch 2: iOS service layer + refactor to pass lint

Option 2
