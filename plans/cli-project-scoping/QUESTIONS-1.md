# Questions - CLI Project Scoping (Round 1)

## Current State

The CLI auth model stores `{ projectSlugPrefix, cwd, sharedSecret, createdAt }` but NO endpoint checks `projectSlugPrefix` against the resource being accessed. Every endpoint returns/operates on everything.

Key data model facts:

- **Projects** belong to exactly one SD (`project.sdId`)
- **Tasks** belong to exactly one project (`task.projectId`) and one SD
- **Notes** (non-task) belong to an SD (`note.sdId`) but have NO project association
- **Folders** belong to an SD (`folder.sdId`)
- One SD can have multiple projects
- There's already a `FolderAccessConfig` type reserved for future use: `{ mode: 'all' | 'allowlist', allowedFolderIds, inheritSubfolders }`

## Design Questions

### Q1: Auth Model Shape

I'm proposing this expanded auth model:

```typescript
interface CLIAuthorization {
  // Access scope
  scope: CLIAccessScope;

  // Metadata
  cwd: string;
  sharedSecret: string;
  createdAt: number;
}

interface CLIAccessScope {
  // Project access: which projects can be accessed
  projects: ProjectAccess;

  // Note/folder access: SD and folder scoping
  storage: StorageAccess;
}

// Option A: simple allowlist
interface ProjectAccess {
  mode: 'all' | 'allowlist';
  // slugPrefixes only used when mode === 'allowlist'
  allowedSlugs: string[];
}

interface StorageAccess {
  mode: 'all' | 'sd-scoped' | 'folder-scoped';
  // Only used when mode !== 'all'
  allowedSdIds?: string[];
  // Only used when mode === 'folder-scoped'
  folderAccess?: FolderAccessConfig;
}
```

Does this direction make sense? Or would you prefer a different shape?

That tracks

### Q2: Init Flow Changes

Currently `notecove init --profile X --project SLUG` creates a single-project auth. With multi-project support, there are a few approaches:

**Option A**: Multiple `--project` flags

```bash
notecove init --profile default --project PROJ1 --project PROJ2
notecove init --profile default --all-projects
```

**Option B**: Separate `add-project` command

```bash
notecove init --profile default --project PROJ1
notecove auth add-project PROJ2
notecove auth add-project --all
```

**Option C**: Single init, then amend

```bash
notecove init --profile default --project PROJ1
notecove init --add-project PROJ2   # amend existing
notecove init --all-projects        # amend to all
```

Which approach do you prefer? Option A seems cleanest for initial setup, but B gives more flexibility for ongoing management.

A with B in case we change our minds after.

### Q3: How to Handle SD/Folder Scoping in Init

For storage access, we need the user to specify what they want:

```bash
# Default: access SDs associated with authorized projects only
notecove init --profile default --project PROJ1

# Explicit all-SD access
notecove init --profile default --project PROJ1 --all-storage

# Folder-scoped (only specific folders)
notecove init --profile default --project PROJ1 --folder FOLDER_ID
```

Or should SD access be implicitly derived from the authorized projects? (i.e., if you're authorized for PROJ1, you get access to PROJ1's SD, including all notes and folders in that SD)

I don't want all SD or all storage unless specified, you have to pick something. So here that would mean a flag to access the entire SD

### Q4: Notes Scoping - SD vs Folder

When authorized for a project, should the CLI have access to:

**Option A**: All notes in the project's SD (simple - since the project belongs to one SD, give access to everything in that SD)

**Option B**: Only notes in specific folders (more restrictive, using the existing `FolderAccessConfig`)

**Option C**: Only task-notes for the project (most restrictive - non-task notes in the same SD are hidden)

My instinct is Option A as the default (SD-scoped), with folder restrictions as an opt-in refinement. Thoughts?

Unless you specify notes access you don't get it. You always have to speicify. Or else it's too easy to grant access to too much. Since the CLI is significantly aimed at use by LLMs, I don't want o accidentally give all access to my SD notes to an LLM

### Q5: Backward Compatibility

The current `.notecove` config file has `{ profileId, projectSlugPrefix, sharedSecret }`. The server-side auth store has `{ projectSlugPrefix, cwd, sharedSecret, createdAt }`.

Should we:

- **Migrate**: Auto-upgrade old configs to new format on first use (single project → allowlist with one entry)
- **Version**: Add a version field and support both formats
- **Break**: Just change the format (since this is pre-release)

Break, but add a version field for future extensibility

### Q6: Approval UX

Currently the native dialog says "CLI is requesting access to project X". With multi-project support, the dialog needs to show what's being requested. Is the native `dialog.showMessageBox()` sufficient, or do we need a custom window for more complex approval UIs?

For example, if someone requests `--all-projects`, the dialog should probably list the projects and make it clear this is broad access.

Agree on listing everything it's ascking for. What do you think?

### Q7: Default Project for Commands

Currently the `.notecove` config has a single `projectSlugPrefix` which commands use as the default project (e.g., `task list` defaults to that project). With multi-project auth, what should the default be?

- **First authorized project** (or most recently added)?
- **Require explicit --project flag** when multiple are authorized?
- **Config-level default**: Store a `defaultProject` in `.notecove`?

require explicity flag

## Relevant Design Documents

- `ADR/storage/format-design.md` - SD structure, data isolation
- `ADR/storage/supplemental.md` - Sync patterns
- `ADR/storage/Storage_Implementation_Tenets.md` - Single-writer, database-first principles
- `ADR/integration/ipc-protocol.md` - IPC patterns (CLI auth dialog uses IPC)
- `ADR/testing/README.md` - Testing strategy catalog

No existing ADR covers CLI auth/access control - this will be new ground.

## Verification Strategy

This feature:

- No sync/CRDT operations: just server-side filtering and 403 responses
- No cross-machine scenarios
- No storage format changes
- Not primarily UI (except auth dialog changes)
- No iOS impact

**Recommended strategies:**

- **Unit tests** for:
  - Access scope resolution (auth model → allowed projects/SDs)
  - Endpoint enforcement (403 when accessing unauthorized resources)
  - Name normalization for project/SD matching
  - Backward compatibility migration of old auth configs
- **Integration-style tests** (mocked server):
  - Verify every endpoint enforces scoping
  - Verify `--all-projects` vs single-project behavior
  - Verify folder access restrictions

Per `ADR/testing/unit-tests.md` patterns.

## Website Documentation Check

`website/features/cli.md` will need updates:

- Document the access scoping model
- Update init command examples for multi-project
- Not a new feature per se - it's hardening existing CLI security
