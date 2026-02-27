Implement 4 new ADR-enforcement lints (high-value, easy to implement):

1. **Fragment Name Lint** (ADR: storage/supplemental.md) — Grep for `.getXmlFragment(` calls, flag any using `'default'` instead of `'content'`
2. **ClientID Reuse Prevention** (ADR: storage/yjs-sync-architecture.md) — Grep for `new Y.Doc({` and flag if `clientID` is passed in options
3. **Origin Filtering Lint** (ADR: storage/yjs-sync-architecture.md) — Verify that update handlers in renderer check origin before processing, and main skips origin `'ipc'`
4. **IPC Namespace Convention** (ADR: integration/ipc-protocol.md) — Grep for raw `ipcRenderer.invoke`/`ipcRenderer.send` bypassing the typed `window.electronAPI` interface

These should follow the same pattern as the existing data-flow lint in the codebase.
