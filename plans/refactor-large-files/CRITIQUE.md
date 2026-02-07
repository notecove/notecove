# Plan Critique

## Potential Issues

### 1. ios-editor.ts - TipTap Extension Dependencies

**Risk**: Extensions have interdependencies (e.g., link autocomplete uses the same popup pattern as @mention, both need postToSwift).

**Mitigation**:

- Extract `swift-bridge.ts` and `utils.ts` FIRST before any extensions
- Ensure each extension imports shared utilities, not each other
- Keep extension-specific state (suggestionPopup, etc.) within each extension file

### 2. ios-bridge.ts - Shared State (openNotes, openFolderTrees)

**Risk**: The bridge maintains global Maps for open documents. Splitting operations into separate files requires access to this shared state.

**Mitigation**:

- Keep the Maps in `index.ts`
- Pass them to operation functions as parameters, or
- Export getter functions: `getOpenNote(noteId)`, `setOpenNote(noteId, doc)`
- Alternatively, use a simple state module that all operation files import

### 3. CRDTManager.swift - Swift Extension Visibility

**Risk**: Swift extensions can access private members of the extended type, but only if they're in the same module. Properties marked `private` won't be accessible from extension files.

**Mitigation**:

- Change `private` to `fileprivate` for members accessed by extensions, or
- Change `private` to `internal` (default) for cross-file access
- Review each property/method's access level before moving

### 4. NoteEditorView.swift - State Sharing

**Risk**: The view has many `@State` and `@Binding` properties. Extracting views requires passing these as bindings.

**Mitigation**:

- TipTapWebView already has its own Coordinator, mostly self-contained
- For helper views, pass only the bindings they need
- Consider using a shared ViewModel if binding chains become complex

### 5. crdt-manager.ts - Method Dependencies

**Risk**: Desktop CRDTManagerImpl methods may call other methods internally. Extracting to modules could break these calls.

**Mitigation**:

- Keep CRDTManagerImpl as a thin wrapper that delegates to modules
- Modules receive `this` (the manager instance) if they need to call other methods
- Alternatively, extract only pure functions that don't need instance state

### 6. React Component Hooks - State Dependencies

**Risk**: Extracted hooks (useNotesListFiltering, etc.) may need access to component state and callbacks.

**Mitigation**:

- Pass necessary state as hook parameters
- Return handlers from hooks that components can use
- Keep hooks focused: filtering returns filter state + handlers, selection returns selection state + handlers
- Components compose these hooks together

### 7. Test File Shared Mocks

**Risk**: Test utilities may have subtle dependencies on test execution order or global state.

**Mitigation**:

- Use factory functions that return fresh mocks each time
- Avoid module-level side effects in test-utils.ts
- Each test file should call setup functions in beforeEach, not at module level

### 8. electron.d.ts - Interface Extension Complexity

**Risk**: TypeScript interface extension/composition for ElectronAPI may cause type inference issues or make the interface harder to navigate.

**Mitigation**:

- Use simple interface extension: `interface ElectronAPI extends NoteAPI, FolderAPI`
- Keep related types near their operations
- Test typecheck thoroughly after changes

---

## Alternative Approaches Considered

### For ios-editor.ts Extensions

**Alternative**: Keep all extensions in one file, just add region markers
**Rejected because**: At 5,317 lines, even regions don't provide the navigation benefit of separate files

### For ios-bridge.ts State

**Alternative**: Use a class instead of a plain object for the bridge
**Rejected because**: The bridge is exposed to Swift/JavaScriptCore as a plain object; changing to class would require Swift changes

### For Swift Extensions

**Alternative**: Use separate helper classes instead of extensions
**Rejected because**: Extensions are idiomatic Swift and maintain the CRDTManager interface

### For Test Files

**Alternative**: Keep large test files, use describe blocks for organization
**Rejected because**: Splitting enables parallel test execution and easier navigation

---

## Refinements to Plan

### 1. ios-bridge State Management

Add a small state module:

```typescript
// ios-bridge/state.ts
import * as Y from 'yjs';

export const openNotes = new Map<string, Y.Doc>();
export const openFolderTrees = new Map<string, FolderTreeDoc>();
export const openProjectsDocs = new Map<string, ProjectsDoc>();
export const noteRefCounts = new Map<string, number>();
export const noteVectorClocks = new Map<string, string>();
```

All operation modules import from state.ts.

### 2. Swift Access Levels

Before moving methods to extensions, audit access levels:

- `bridge`, `jsContext` need to be `internal` (not `private`)
- `storageManager` needs to be `internal`
- Helper methods used across extensions need `internal`

### 3. React Hooks Interface Pattern

For extracted hooks, use a consistent pattern:

```typescript
// useNotesListFiltering.ts
interface UseNotesListFilteringProps {
  notes: Note[];
  tasks: Task[];
  // ... other dependencies
}

interface UseNotesListFilteringReturn {
  filteredNotes: Note[];
  filteredTasks: Task[];
  viewFilter: ViewFilter;
  setViewFilter: (filter: ViewFilter) => void;
  // ... other returns
}

export function useNotesListFiltering(
  props: UseNotesListFilteringProps
): UseNotesListFilteringReturn {
  // implementation
}
```

---

## Execution Order Considerations

### Dependencies Between Phases

- **Phases 1.1 & 1.2** (shared package) are independent of each other
- **Phases 2.1 & 2.2** (iOS) are independent of each other and of Phase 1
- **Phase 3** (desktop crdt-manager) could learn from Phase 1.2 patterns
- **Phases 4.1 & 4.2** (desktop components) are independent of each other
- **Phase 5** (tests) should happen AFTER the code they test is refactored

### Recommended Parallelization

If multiple people work on this:

- Person A: Phase 1.1 (ios-editor.ts)
- Person B: Phase 2.1 (CRDTManager.swift)

Then:

- Person A: Phase 1.2 (ios-bridge.ts)
- Person B: Phase 2.2 (NoteEditorView.swift)

Desktop phases (3, 4, 5, 6) can follow sequentially or in parallel.

---

## Risk Assessment

| Phase                       | Risk Level | Notes                                |
| --------------------------- | ---------- | ------------------------------------ |
| 1.1 ios-editor.ts           | Medium     | Many interdependencies in extensions |
| 1.2 ios-bridge.ts           | Medium     | Shared state management              |
| 2.1 CRDTManager.swift       | Low-Medium | Access level changes needed          |
| 2.2 NoteEditorView.swift    | Low        | Mostly self-contained pieces         |
| 3 crdt-manager.ts           | Low        | Smaller file, clearer boundaries     |
| 4.1 FolderTree.tsx          | Low        | Standard React extraction            |
| 4.2 NotesListPanel.tsx      | Low        | Standard React extraction            |
| 5.1 database.test.ts        | Low        | Straightforward test splitting       |
| 5.2 NotesListPanel.test.tsx | Low        | Straightforward test splitting       |
| 6 electron.d.ts             | Low        | Type-only changes                    |

---

## Final Checklist Before Implementation

- [ ] Verify shared package build scripts work with subdirectory structure
- [ ] Check iOS Xcode project for file references (may need to add new files)
- [ ] Review jest.config.ts test patterns for split test files
- [ ] Ensure feature branch is up to date with main
- [ ] Document rollback strategy if issues arise

---

## Conclusion

The plan is solid. Key refinements:

1. Create state module for ios-bridge shared Maps
2. Audit Swift access levels before creating extensions
3. Use consistent interface pattern for React hooks
4. Phase 5 (tests) should follow the phases they test

Ready for implementation pending user approval.
