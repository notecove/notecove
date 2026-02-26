# swift-data-flow-lint

Enforces [ADR/architecture/data-flow.md](../../ADR/architecture/data-flow.md) by detecting
`CRDTManager` references in iOS View files using SwiftSyntax AST analysis.

## Rule

**Views must not access CRDTManager directly.** Views should:

- Read from `DatabaseManager` (the DB is the read layer)
- Write through `*DataBridge` services (which handle CRDT + DB updates)

## Usage

```bash
# Build and run
cd tools/swift-data-flow-lint
swift run swift-data-flow-lint --allowlist DebugUtilitiesView.swift packages/ios/NoteCove/Views/

# Or after building
swift build -c release
.build/release/swift-data-flow-lint --allowlist DebugUtilitiesView.swift packages/ios/NoteCove/Views/
```

## Requirements

- Swift 6.0+ (Xcode 16+)
- SwiftSyntax 600.x (resolved automatically via SPM)
