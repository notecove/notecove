# Questions - Round 1

## Questions

1. **Folder path ambiguity across SDs**: A folder path like "foo/bar" could exist in multiple SDs. When `--notes` is used (SD-scoped to project SDs), should we resolve against the project's SDs? If `--folder "foo/bar"` is specified without `--notes`, we already error ("--folder requires --notes"). So the SD context comes from the project(s). If the same path exists in multiple SDs, should we error or include all matches?

2. **Folder path case sensitivity**: Folder names in the CRDT are stored as-is. Should path matching be case-sensitive or case-insensitive? The IDs use lowercase crockford base32, but folder names can have any case.

3. **What the server should return on validation failure**: Currently `/cli/auth` returns `{ approved: boolean, sharedSecret?: string }`. For validation errors (unknown project slug, folder path not found), should we add an `error?: string` field and return `{ approved: false, error: "..." }`, or use HTTP error codes (400)?

## Relevant Design Documents

- `ADR/storage/format-design.md` - Folder trees are per-SD, relevant to understanding path resolution scope
- `ADR/testing/unit-tests.md` - Testing patterns for unit tests

## Verification Strategy

This feature is purely CLI + server-side auth validation logic. No sync, CRDT, cross-machine, UI, or iOS impact.

| Strategy       | Applicability                                                |
| -------------- | ------------------------------------------------------------ |
| Unit tests     | Yes - test path parsing, folder resolution, validation logic |
| E2E Playwright | No - not a UI feature                                        |
| Multi-instance | No - no sync involved                                        |
| iOS testing    | No - CLI only                                                |

**Recommended**: Unit tests for:

- Path parsing (splitting on unescaped `/`, handling `\/` escapes)
- `isValidBase32Id` to distinguish ID from path
- Server-side folder path resolution (mock DB, test path→ID mapping)
- Server-side validation (unknown slugs, missing folders)
- `formatScopeDetail` showing resolved names instead of raw IDs

## Website Documentation

The `website/features/cli.md` was just updated with `--folder <id>` examples. Will need a minor update to show that paths are also accepted. Not a new feature - just a refinement.
