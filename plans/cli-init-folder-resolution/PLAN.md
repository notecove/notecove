# CLI Init Folder Resolution & Validation

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md)

## Design Decisions

- `--folder` accepts: crockford base32 ID, bare path (`foo/bar`), or SD-prefixed path (`/sdname/foo/bar`)
- Leading `/` signals SD-prefixed format; bare paths search all authorized SDs
- Backslash escapes literal `/` in folder names: `my\/folder`
- Case-insensitive matching for both folder names and SD names
- Bare path that matches in multiple SDs → 400 error with disambiguation guidance
- SD-prefixed path always works (even with single SD)
- Server validates ALL refs at init time: project slugs, folder IDs/paths → HTTP 400 on failure
- Approval dialog shows resolved human-readable names (project names, folder paths) not raw IDs
- `isValidBase32Id()` (26-char crockford) distinguishes ID from path
- Server returns `resolvedScope` in response so CLI writes resolved IDs (not raw paths) to config

## Tasks

### Step 1: Path parsing utility

- [x] 🟩 Write tests for `parseFolderRef()` (14 tests)
  - ID detection, bare paths, nested paths, escaped slashes, SD-prefixed, edge cases
- [x] 🟩 Implement `parseFolderRef()` in `cli-auth/cli-folder-path.ts`
  - Returns `{ kind: 'id', id }` or `{ kind: 'path', sdName?, segments }` or `{ kind: 'error', message }`

### Step 2: Server-side scope validation and resolution

- [x] 🟩 Write tests for `validateAndResolveScope()` (16 tests)
  - Project slug validation, folder ID resolution, folder path resolution
  - Ambiguity detection, SD-prefixed paths, case-insensitive matching, passthrough
- [x] 🟩 Implement `validateAndResolveScope()` in `cli-auth/cli-scope-validation.ts`
  - Returns `{ resolvedScope, resolvedDetails }` or throws descriptive error

### Step 3: Wire validation into `/cli/auth` endpoint

- [x] 🟩 Update `/cli/auth` in `cli-server.ts` to call `validateAndResolveScope()` before dialog
  - Validation failure → 400 with error message
  - Success → pass resolvedScope + resolvedDetails to `handleCLIAuthRequest()`

### Step 4: Approval dialog shows resolved names

- [x] 🟩 Write tests for `formatScopeDetail()` with resolved details (4 tests)
- [x] 🟩 Update `formatScopeDetail()` to show project names and folder paths
- [x] 🟩 Update `handleCLIAuthRequest()` to accept and pass through `ResolvedScopeDetails`
- [x] 🟩 Return `resolvedScope` in auth response so CLI writes resolved IDs to config

### Step 5: CLI init command updates

- [x] 🟩 Update `--folder` help text to describe path syntax
- [x] 🟩 Handle 400 errors from server with clear CLI error messages
- [x] 🟩 Update `requestCLIAccess` return type to include `resolvedScope`
- [x] 🟩 Write resolved scope (not original) to `.notecove` config file
- [x] 🟩 Update `website/features/cli.md` with folder path examples

## Deferred Items

None

## Design Compliance

- **ADR/storage/format-design.md**: Folder trees are per-SD. Resolution correctly scopes path lookup to authorized SDs.
- **ADR/testing/unit-tests.md**: All logic tested with unit tests before implementation.
