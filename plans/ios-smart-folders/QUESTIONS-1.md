# Questions - iOS Smart Folders

## Relevant Design Documents

- `ADR/storage/format-design.md` - virtual-folders storage path
- `ADR/storage/yjs-sync-architecture.md` - virtual-folder activity type
- `plans/virtual-folders/plan-final.md` - Phase 7 outline

## Open Questions

None — the patterns are clear from the existing codebase:

- Bridge: follows project-operations.ts pattern (SmartFolderDoc CRUD)
- Sync: follows ProjectsSyncManager pattern (load CRDT → cache in SQLite)
- UI: follows FolderTreeView + ProjectListView patterns
- iOS currently read-only for smart folders (created on desktop, viewed on iOS)
  - Create/edit can be added later but CRDT write operations are already in the bridge

## Verification Strategy

- XCTest: Not practical for this feature (SwiftUI views, bridge integration)
- iOS build verification: `xcodebuild build` must pass
- Manual verification: Create smart folders on desktop, verify they appear and work on iOS
- Desktop test suite: Must still pass (shared package changes)
