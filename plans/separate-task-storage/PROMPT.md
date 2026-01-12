# Feature Prompt: Separate Task Storage

separate storage for notes/folders from projects/tasks. Activity log needs changes too.
Tasks should be stored separately:

```
{SD}/
├── notes/
│   └── {noteId}/logs/           ← Regular notes only
├── tasks/
│   └── {taskId}/logs/           ← Tasks only (NEW)
└── projects/
    └── logs/                    ← Project config
```

Benefits:

- No task-appearing-as-note bug
- Semantically clear at storage level
- No race condition
- No fragile SQLite-based discrimination
- Clean separation of concerns

Changes Required:

1. Task creation writes to tasks/ not notes/
2. ActivitySync watches both notes/ and tasks/ directories
3. File watcher watches tasks/ directory
4. Remove note/task discrimination from note queries (they're separate)
5. Update CRDT manager to handle task directory structure

The activity log currently has `{noteid}|{profileid}|{sequenceno}` -- for this sort of structure, instead we should have `{itemtype}|{itemid}|{sequenceno}`
where itemtype is one of `project`, `task`, `note`, `folder`. In the case of folder/project, the item_id can be a fixed value that's ignored, or maybe just elide the `{itemid}` altogether.

This way, except where we poll and that sort of thing as backup/performance, the activity directory is the only directory that instances need to watch.

Make sure to include the iOS side of this.
