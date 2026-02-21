# Questions - CLI Project Scoping (Round 2)

## Q8: Task Content vs Notes Access

Tasks are implemented as notes with `isTask=true` - their content lives in CRDTs, same as regular notes. Currently `task show` reads task content from the CRDT.

If a user has project access but NOT notes access, should they still be able to:

- Read/write task content (description body)? I'd assume yes - tasks are the core project artifact.

yes

- Or should task content require separate "notes access"?

My assumption: **project access includes full task access (metadata + content)**. "Notes access" only controls non-task notes. Does that match your intent?

correct

## Q9: Folder Access

Folders are SD-scoped. If you have project access but NOT notes access:

- Can you list/create/modify folders? (Probably not, since folders are for organizing notes)
  no

- Or should folder operations require notes access?
  yes

My assumption: **folder access follows notes access** - you need notes access to interact with folders.
correct

## Q10: How to Specify Notes Access in Init

Given "you must explicitly ask for notes access", what flags make sense?

```bash
# Project-only access (tasks only, no notes, no folders)
notecove init --profile default --project PROJ1

# Project + all notes in that project's SD
notecove init --profile default --project PROJ1 --notes

# Project + notes in specific folders only
notecove init --profile default --project PROJ1 --notes --folder FOLDER_ID --folder FOLDER_ID2

# Project + all notes across all SDs (broad)
notecove init --profile default --all-projects --all-notes
```

Does `--notes` as the flag name work? Or something like `--include-notes`?

that works

## Q11: Task Access to Folders

Tasks can be in folders (`task.folderId`). With project-only access (no notes access), should the CLI:

- Still be able to filter tasks by folder (`task list --folder X`)?
- Still see `folderPath` in task responses?

I'd say yes - task metadata includes folder info, and you authorized for the project. The restriction is on _note_ operations and _folder_ CRUD, not on seeing folder info in task responses.

yes

## Q12: Native Dialog Detail Level

For the approval dialog, I'll format the `detail` field as a summary of what's being requested. Something like:

```
Projects: PROJ1, PROJ2
Notes access: Yes (all notes in project SDs)
Folder restrictions: None
Working directory: /path/to/cwd
```

Or for restricted:

```
Projects: PROJ1
Notes access: Folders only (Work, Personal)
Working directory: /path/to/cwd
```

If the list gets very long, native dialog should still handle it fine. Sound good?

Make it so #1
