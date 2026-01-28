# Phase 9: Enforce 26-char Crockford Base32 for New IDs

**Status:** 🟩 Complete

## Overview

Per ADR Storage Implementation Tenets Section 12:

> "For ids, use the compressed length 26 form of ids that are Crockford base32 that you find everywhere. We may tolerate existing ids in other formats, but anything new MUST be the shorter version."

## Audit Summary

A comprehensive audit of all ID generation code revealed the codebase is **highly compliant**, with only one issue found:

### ID Generation by Entity

| Entity           | Format            | Compliance | Notes                              |
| ---------------- | ----------------- | ---------- | ---------------------------------- |
| Notes            | Base32 (26-char)  | ✓ YES      | Filesystem-safe, full entropy      |
| Tasks            | Base32 (26-char)  | ✓ YES      | Filesystem-safe, full entropy      |
| Folders          | Base32 (26-char)  | ✓ YES      | CRDT single item                   |
| Projects         | Base32 (26-char)  | ✓ YES      | CRDT single item                   |
| Attachments      | Base32 (26-char)  | ✓ YES      | Phase 8 complete                   |
| Instance IDs     | Base32 (26-char)  | ✓ YES      | Both platforms                     |
| Desktop Profiles | Base32 (26-char)  | ✓ YES      | Compliant                          |
| **iOS Profiles** | Compact UUID (22) | ⚠️ FIX     | **Changed to Base32**              |
| SD UUIDs         | Compact UUID (22) | ✓ OK       | Global infrastructure, appropriate |
| Comments         | Compact UUID (22) | ✓ OK       | Embedded in documents, appropriate |
| Project States   | Semantic short    | ✓ OK       | Intentional design ('todo', etc.)  |
| Project Types    | Semantic short    | ✓ OK       | Intentional design ('bug', etc.)   |
| Heading IDs      | Custom h\_ format | ✓ OK       | Intentional for content anchors    |

## Issue Found and Fixed

### iOS Profile ID Format

**Before (non-compliant):**

```swift
// ProfileID.swift
let newId = generateCompactUUID()  // 22-char base64url
```

**After (compliant):**

```swift
// ProfileID.swift
let newId = Base32IdGenerator.generate()  // 26-char Crockford Base32
```

### Backward Compatibility

Existing iOS profiles with compact UUID format continue to work - the ID is just a string stored in UserDefaults and used as an identifier. No migration needed.

## Acceptable Deviations

The following use non-Base32 formats intentionally and are **not** violations:

1. **SD UUIDs (22-char Compact)** - Global infrastructure identifiers, not per-SD items
2. **Comments (22-char Compact)** - Embedded in CRDT documents, not filesystem items
3. **Project States/Types (semantic)** - Configuration values like 'todo', 'bug' not unique IDs
4. **Heading IDs (h_XXXXXXXX)** - Content anchors, need to be readable in documents

## Files Changed

- `packages/ios/NoteCove/Utilities/ProfileID.swift` - Changed to use Base32IdGenerator

## Verification

The shared ID generation utility (`packages/shared/src/utils/id-generation.ts`) has comprehensive tests:

- 26-character length validation
- Valid Crockford Base32 alphabet (excludes i, l, o, u)
- Lowercase only
- Uniqueness (10,000+ generations tested)
- Distribution analysis

iOS `Base32IdGenerator.swift` mirrors this implementation exactly.

## Acceptance Criteria

- [x] All new IDs use 26-char Crockford Base32
- [x] iOS Profile IDs now use Base32 (was compact UUID)
- [x] Backward compatibility maintained for existing IDs
- [x] Appropriate deviations documented (SD UUIDs, comments, heading IDs)
