# Phase 6 — Tooling & Infrastructure

**Progress:** `100%`

Note: MED-5 (shared tsconfig.base.json) moved to Phase 1b — catching type errors early is more valuable.

## Steps

### 1. MED-4: Upgrade @tiptap/suggestion

- [x] 🟩 Update `packages/shared/package.json`: `@tiptap/suggestion` 2.11.5 → 3.14.0 (match desktop)
- [x] 🟩 Check for breaking API changes between v2 and v3 — same API surface
- [x] 🟩 Update any affected code in shared package — none needed
- [x] 🟩 Run `pnpm install` and verify build + tests pass

### 2. MED-6: Adopt AppError/ConsoleLogger (scoped)

Scope: storage managers + IPC handlers only. Not a codebase-wide sweep.

- [x] 🟩 Write test: AppError preserves cause chain and context — already existed in `app-error.test.ts`
- [x] 🟩 Replace raw `new Error()` + `console.error()` in storage managers (`crdt-storage-engine.ts`, `append-log-manager.ts`, crash-recovery)
  - `crdt-storage-engine.ts`: Added optional `logger?: Logger` to params, fallback to `consoleLogger`
  - `append-log-manager.ts`: Replaced `throw new Error` with `throw new AppError` (structured context)
  - `crash-recovery.ts`: Added optional `logger?: Logger` to constructor
- [x] 🟩 Replace in IPC handlers (`packages/desktop/src/main/ipc/handlers/*.ts`)
  - 64 `console.error/warn` calls replaced with `ctx.logger.error/warn` across 14 handler files
  - Added `logger: Logger` to `HandlerDependencies` interface
- [x] 🟩 Wire `ConsoleLogger` as default logger in main process
  - Created `packages/desktop/src/main/logger.ts` with `mainLogger` singleton
  - Wired into `IPCHandlers` construction in `index.ts`
- [x] 🟩 Verify tests pass (don't break existing error handling)
  - Updated test mocks: `buildHandlerDeps`, `image-handlers.test.ts`, `feature-flag-handlers.test.ts`
  - Fixed `projects-storage.test.ts` assertion for new logger format
  - Fixed `AppError.cause` override modifier (TS error)

### 3. MED-3: End-to-End IPC Type Safety

Per ADR/integration/ipc-protocol.md, the typed channel map must encode:

- Promise-based returns for all commands
- Uint8Array transfer for CRDT data
- Ref counting semantics (load/unload)
- `on<EventName>` cleanup callback pattern

Steps:

- [x] 🟩 Write test: type-level test that intentionally mismatches channel signature → compile error
  - Created `ipc-contract.typetest.ts` with `@ts-expect-error` annotations
  - 6 negative tests: wrong param type, missing param, invalid channel, wrong return type, bad event name, bad channel for type helpers
- [x] 🟩 Define `IPCContract` type in desktop types
  - Created `contract.ts` with `IPCCommandContract` (32 commands) and `IPCEventContract` (11 events)
  - Type helpers: `IPCParams<C>`, `IPCResult<C>`, `IPCEventPayload<E>`
- [x] 🟩 Create typed channel map linking preload API methods to main handler types
  - Created `typed-ipc.ts` with `typedHandle()` for main process
  - Created `preload/typed-invoke.ts` with `typedInvoke()` for renderer
- [x] 🟩 Add type-level validation that preload and main agree on channels + payloads
  - Type-level test validates both sides against the same contract
- [x] 🟩 Verify typecheck catches intentional mismatches — all 6 `@ts-expect-error` lines pass
- [x] 🟩 Consider: should this warrant its own ADR? Document decision.
  - Decision: No separate ADR — added "Type Safety" section to existing `ipc-protocol.md`
  - Rationale: implementation enhancement, not architectural change

### 4. Update Plan

- [x] 🟩 Update PLAN.md and this file with progress
