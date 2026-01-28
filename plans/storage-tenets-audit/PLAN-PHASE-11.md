# Phase 11: Remove `updates/` Subdirectory and yjson Files

## Summary

The `updates/` directory and `.yjson` files are legacy format from before the transition to append-only `.crdtlog` files in `logs/` directories. This phase audits usage and removes dead code paths while maintaining backward compatibility for migration.

## Audit Results

### Current State

1. **New data format**: `.crdtlog` files in `logs/` directory (append-only binary log)
2. **Legacy format**: `.yjson` files in `updates/` directory (individual update files)
3. **Migration**: `StorageMigration` class converts `.yjson` to `.crdtlog`

### Files Referencing `updates/` Directory

| File              | Usage                                    | Action                                                                        |
| ----------------- | ---------------------------------------- | ----------------------------------------------------------------------------- |
| `sd-structure.ts` | Defines paths and creates directories    | Remove from `initializeNote/Task/Project`, keep in path getters for migration |
| `migration.ts`    | Reads from `updates/` for migration      | Keep (needed for backward compat)                                             |
| `types.ts`        | Type definitions include `updates` field | Keep for now (used by migration)                                              |
| Tests             | Test the old format                      | Keep (validates migration)                                                    |

### Files Referencing `.yjson` Files

| File                   | Usage                                    | Action                                                                     |
| ---------------------- | ---------------------------------------- | -------------------------------------------------------------------------- |
| `update-format.ts`     | Defines format, parse/generate filenames | Keep `parseUpdateFilename` (migration), deprecate `generateUpdateFilename` |
| `migration.ts`         | Reads `.yjson` files                     | Keep (needed for backward compat)                                          |
| `node-fs-adapter.ts`   | Flag byte protocol for `.yjson`          | Keep (needed to read legacy files)                                         |
| `migrate-flag-byte.ts` | Migration tool                           | Keep (one-time migration)                                                  |
| `inspect-updates.ts`   | Debug tool                               | Consider removing or keep for debugging                                    |
| `ios-bridge.ts`        | Exports utilities                        | Remove `generateUpdateFilename` export if unused by iOS                    |
| Tests                  | Test parsing/generation                  | Keep parsing tests, can remove generation tests                            |

### Code Path Analysis

**Write paths (can be removed)**:

- `generateUpdateFilename()` - generates `.yjson` filenames for new files
- `sd-structure.ts:initializeNote()` - creates `updates/` directory
- `sd-structure.ts:initializeTask()` - creates `updates/` directory
- `sd-structure.ts:initializeProject()` - creates `updates/` directory

**Read paths (must keep for migration)**:

- `parseUpdateFilename()` - parses `.yjson` filenames
- `migration.ts` - migrates from `.yjson` to `.crdtlog`
- `node-fs-adapter.ts` flag byte protocol - reads legacy `.yjson` files

## Tasks

- [x] 🟩 Audit code for `updates/` directory usage
- [x] 🟩 Audit code for `.yjson` file usage
- [x] 🟩 Remove `updates/` directory creation from `initializeNote/Task/Project`
- [x] 🟩 Add `logs` to `ProjectPaths` type
- [x] 🟩 Add deprecation comments to legacy code (`updates`, `generateUpdateFilename`)
- [x] 🟩 Verify iOS doesn't use `.yjson` (confirmed - uses `.crdtlog`)
- [x] 🟩 Update tests to expect `logs/` instead of `updates/`
- [x] 🟩 Update PLAN.md

## Implementation Notes

The migration system should remain functional because:

1. Existing users may have `.yjson` files that haven't been migrated
2. Migration happens on-demand when loading notes
3. No automatic cleanup is performed (tech debt - could be future phase)

## Tech Debt (Future)

- Consider adding a cleanup phase that removes migrated `.yjson` files
- Consider removing `updates/` directories after all files migrated
- Eventually remove migration code entirely (major version bump)
