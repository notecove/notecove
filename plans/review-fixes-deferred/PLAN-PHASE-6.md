# Phase 6 — Tooling & Infrastructure

**Progress:** `0%`

Note: MED-5 (shared tsconfig.base.json) moved to Phase 1b — catching type errors early is more valuable.

## Steps

### 1. MED-4: Upgrade @tiptap/suggestion

- [ ] 🟥 Update `packages/shared/package.json`: `@tiptap/suggestion` 2.11.5 → 3.x (match desktop)
- [ ] 🟥 Check for breaking API changes between v2 and v3
- [ ] 🟥 Update any affected code in shared package
- [ ] 🟥 Run `pnpm install` and verify build + tests pass

### 2. MED-6: Adopt AppError/ConsoleLogger (scoped)

Scope: storage managers + IPC handlers only. Not a codebase-wide sweep.

- [ ] 🟥 Write test: AppError preserves cause chain and context
- [ ] 🟥 Replace raw `new Error()` + `console.error()` in storage managers (`crdt-storage-engine.ts`, `append-log-manager.ts`, crash-recovery)
- [ ] 🟥 Replace in IPC handlers (`packages/desktop/src/main/ipc/handlers/*.ts`)
- [ ] 🟥 Wire `ConsoleLogger` as default logger in main process
- [ ] 🟥 Verify tests pass (don't break existing error handling)

### 3. MED-3: End-to-End IPC Type Safety

Per ADR/integration/ipc-protocol.md, the typed channel map must encode:

- Promise-based returns for all commands
- Uint8Array transfer for CRDT data
- Ref counting semantics (load/unload)
- `on<EventName>` cleanup callback pattern

Steps:

- [ ] 🟥 Write test: type-level test that intentionally mismatches channel signature → compile error
- [ ] 🟥 Define `IPCContract` type in shared or desktop types
- [ ] 🟥 Create typed channel map linking preload API methods to main handler types
- [ ] 🟥 Add type-level validation that preload and main agree on channels + payloads
- [ ] 🟥 Verify typecheck catches intentional mismatches
- [ ] 🟥 Consider: should this warrant its own ADR? Document decision.

### 4. Update Plan

- [ ] 🟥 Update PLAN.md and this file with progress
