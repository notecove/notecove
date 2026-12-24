# NoteCove iOS

NoteCove for iOS brings powerful note-taking capabilities to your iPhone and iPad with full feature parity with the desktop app.

## Features

### Note Management

- ✅ Create, edit, and organize notes
- ✅ Rich text editing with Markdown support
- ✅ Full-text search across all notes
- ✅ Pin important notes to the top
- ✅ Inter-note links with `[[Note Title]]` syntax
- ✅ Heading links with `[[Note Title#Heading]]` syntax
- ✅ Same-note heading links with `[[#Heading]]` syntax

### Organization

- ✅ **Folder hierarchy** - Create nested folders to organize notes
- ✅ **Folder paths** - See folder path for each note in list and editor breadcrumb
- ✅ **Tags** - Organize notes with hashtags (`#work`, `#project`, etc.)
- ✅ **Tag filtering** - Filter notes by tags with tri-state logic (none/include/exclude)
- ✅ **Recently Deleted** - Safety net for deleted notes with 30-day retention

### Editor Features

- ✅ **Maximize editor** - Full-screen distraction-free writing mode
- ✅ **Breadcrumb path** - Shows storage directory and folder hierarchy in editor header
- ✅ **Create in folder** - New notes automatically created in selected folder context
- ✅ **Auto-save** - Changes saved automatically to local storage

### Sync & Storage

- ✅ **Local-first** - All notes stored locally on device
- ✅ **Multiple storage directories** - Organize notes across different folders
- ✅ **iCloud sync** - Sync notes across iOS devices via iCloud Drive (coming soon)
- ✅ **CRDT-based** - Conflict-free collaborative editing foundation

## Platform-Specific Features

### iOS-Only Features

- **Maximize editor** - Expand editor to full screen for focused writing
  - Tap maximize icon in toolbar
  - Returns to three-column layout when minimized
  - Does NOT persist across app launches

### Feature Parity with Desktop

| Feature                   | Desktop | iOS |
| ------------------------- | ------- | --- |
| Folder hierarchy          | ✅      | ✅  |
| Folder paths in note list | ✅      | ✅  |
| Breadcrumb in editor      | ❌      | ✅  |
| Tags panel                | ✅      | ✅  |
| Tri-state tag filtering   | ✅      | ✅  |
| Recently Deleted          | ✅      | ✅  |
| Delete/Restore notes      | ✅      | ✅  |
| Pin notes                 | ✅      | ✅  |
| Inter-note links          | ✅      | ✅  |
| Heading links             | ✅      | ✅  |
| Full-text search          | ✅      | ✅  |
| Maximize editor           | ❌\*    | ✅  |

\*Desktop uses resizable panes instead

## Architecture

### Core Components

- **CRDTManager** - Manages Yjs CRDT documents for notes and folder trees
- **DatabaseManager** - SQLite database for search and metadata (GRDB.swift)
- **BackgroundSyncService** - Syncs filesystem to database in background
- **StorageDirectoryManager** - Manages multiple storage directories with security-scoped bookmarks

### Bridge Architecture

- **JavaScriptCore bridge** - Connects Swift to TypeScript utilities
- **Shared utilities** - Reuses logic from `@notecove/shared` package
  - Tag extraction
  - Folder path building
  - Recently Deleted folder detection

### Storage

- **Notes**: `.crdt` files (Yjs state vectors)
- **Folder tree**: `folders.crdt` file per storage directory
- **Incremental logs**: `.log` files for sync efficiency
- **Database**: SQLite for search and UI queries

## Testing

### Test Coverage

- **Unit tests**: Core utilities, models, CRDT operations
- **Integration tests**: Cross-feature workflows (delete, restore, tags)
- **Feature parity tests**: Ensures iOS matches desktop behavior

### Running Tests

```bash
# Run all tests
xcodebuild test -scheme NoteCove -destination 'platform=iOS Simulator,name=iPhone 17,OS=27.0'

# Run specific test suite
xcodebuild test -scheme NoteCove -only-testing:NoteCoveTests/FeatureParityIntegrationTests

# Run CI checks (SwiftLint + tests + coverage)
./scripts/ci-local.sh
```

### Code Quality

- **SwiftLint** - Enforces Swift style guide
- **Code coverage** - Minimum 8% coverage gate (baseline 10%)
- **CI checks** - Must pass before commits

## Development

### Setup

1. Open `NoteCove.xcodeproj` in Xcode
2. Select target device/simulator
3. Build and run (`Cmd+R`)

### Debugging

- **Debug View** - Tap ant icon 5 times in sidebar to access debug utilities
  - Tag Extraction Tester
  - Folder Path Tester
  - Note State Inspector
- **Console Logs** - Use DebugLogger for categorized logging
  - Categories: general, database, crdt, storage, sync, ui, bridge, network
  - Levels: debug, info, warning, error

### Building Bundles

When updating TypeScript bridge code:

```bash
# Build iOS bridge bundle
cd packages/crdt
pnpm build:ios-bridge

# Build editor bundle
pnpm build:ios-editor

# Copy to iOS project (bundles are committed to repo)
```

## Contributing

### Code Style

- Follow SwiftLint rules (see `.swiftlint.yml`)
- Add doc comments to public APIs
- Write tests for new features
- Update PLAN.md with progress

### Git Workflow

1. Create feature branch
2. Implement changes with tests
3. Run CI checks: `./scripts/ci-local.sh`
4. Commit with canary: `nc_canary=1 nc_ci_passed=1 git commit`
5. Create PR for review

## Documentation

### User Documentation

- **Website**: `website/features/` - User-facing feature docs
- **Feature parity**: `plans/ios-feature-parity/` - Implementation plan

### Code Documentation

- **Inline docs**: Swift doc comments on classes and methods
- **DEBUGGING.md**: Debug utilities guide
- **TESTING.md**: Test coverage requirements

## License

Copyright © 2024 Riley Csillag. Licensed under the Apache License, Version 2.0. See `LICENSE` at the repo root.
