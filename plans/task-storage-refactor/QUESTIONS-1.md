# Questions - Phase 1: Analysis & Understanding

## Summary of Current State

After analyzing the codebase, I've found that **task storage is already correctly implemented** using its own dedicated store! Here's what exists:

### ✅ Already Implemented

1. **Task Storage Structure**: Tasks are stored under `{SD}/tasks/{first}/{second}/{taskId}/logs/` with sharded paths using Crockford base32 IDs (packages/shared/src/storage/task-storage-manager.ts)

2. **CRDT Log Files**: Log filenames follow the pattern `{profileId}.{instanceId}.{timestamp}.crdtlog` with append-until-max-limit behavior (10 MB limit)

3. **Activity Logging**: Activity file format is `task|{taskId}|{sequenceno}` in `{SD}/activity/{profileId}.{instanceId}.log` (packages/shared/src/storage/activity-logger.ts:8)

4. **Storage Abstraction**: AppendLogManager has dedicated `getTaskPaths()`, `writeTaskUpdate()`, and `loadTask()` methods that mirror the note storage pattern (packages/shared/src/storage/append-log-manager.ts:125-143)

5. **Integration Tests**: Comprehensive integration tests exist validating the correct storage structure (packages/desktop/src/main/**tests**/task-storage-integration.test.ts)

### 🔍 What This Means

The storage refactoring you mentioned **has already been completed**. Tasks are NOT stored in note storage - they have their own dedicated storage following the exact pattern you described in your prompt.

However, looking at the original task tracking plan (plans/task-tracking-system/PLAN.md), I see:

- **Phase 4-bis** (line 245-282): "Project CRDT Persistence" is marked 🟥 To Do
- This phase was about moving projects from SQLite-only to CRDT storage
- **This is different from task storage** - it's about project configuration storage

## Questions for Clarification

### Question 1: What Needs Refactoring?

Given that task storage is already correctly implemented with its own dedicated store under `{SD}/tasks/`, can you clarify what specifically needs to be refactored or fixed?

**Options:**
a) You want me to proceed with **Phase 4-bis** (Project CRDT Persistence), which is about moving **projects** (not tasks) to CRDT storage?
b) There's a specific issue with the existing task storage implementation that needs fixing?
c) Something else in the task tracking system needs adjustment after the storage refactoring?

I thought task storage was still intermingled with note storage. That turns out to be 100% wrong (Woooo!). However projects, at least aren't properly replicating over

### Question 2: Phase 4-bis Scope

If the goal is to complete Phase 4-bis (Project CRDT Persistence), should I:

a) Follow the existing Phase 4-bis plan as written?
b) Update the plan first based on the recent storage refactoring (since the plan may reference old patterns)?
c) Skip Phase 4-bis and jump directly to Phase 5 (CLI Infrastructure)?

b - we're at least writing crdt records and activity for tasks and projects, but past that I don't know where we are.

### Question 3: Relationship to Original Plan

The original plan shows phases 5-11 remaining. After we clarify what needs to be done with storage, should I:

a) Continue with the remaining phases (5-11) of the original task tracking plan?
b) Focus only on specific phases?
c) Revise the entire remaining plan based on current state?

Basically continue on with 5-11, but see if anything in the plan needs updating because of the storage change. The general goals of the phases is correct.

### Question 4: Existing Phase-4-bis Work

When you mentioned "I realized after doing phase-4-bis that I had made a mistake putting tasks into note storage", was this:

a) A reference to **project** storage (which Phase 4-bis is actually about), not task storage?
b) Something that was attempted but then rolled back before the current correct implementation?
c) A misunderstanding of what's currently in the codebase?

Originally, I thought to unify folder and project storage into a general "Configuration" and task and note storage into "large number of things" storage, and realized this was a mistake, and have spent a few days now demingling things to what you found. So we got partway into 4-bis but from the look of the plan document, no progress was recorded, despite the fact that we are emitting crdt logs now.

## Current State Evidence

For reference, here's proof that task storage is already correct:

```typescript
// packages/shared/src/storage/append-log-manager.ts:125-143
private getTaskPaths(sdId: string, taskId: string): { logs: string; snapshots: string; root: string } {
  const sdPath = this.getSDPath(sdId);
  // Generate sharded path: tasks/a/b/abc123/ (with trailing slash)
  const shardedRelativePath = getShardedPath('tasks', taskId);
  // Remove trailing slash before joining to avoid double slashes
  const taskRoot = this.fs.joinPath(sdPath, shardedRelativePath.slice(0, -1));
  return {
    root: taskRoot,
    logs: this.fs.joinPath(taskRoot, 'logs'),
    snapshots: this.fs.joinPath(taskRoot, 'snapshots'),
  };
}
```

```typescript
// packages/shared/src/storage/activity-logger.ts:8
// Format: itemtype|itemid|sequenceno
// - itemtype: 'note' | 'task' | 'folder' | 'project' | 'media-note' | 'media-task'
```

Integration test confirms:

```typescript
// packages/desktop/src/main/__tests__/task-storage-integration.test.ts:176-180
// Assert 2: Verify activity log entry format: task|{taskId}|{seq}
const taskActivityLines = activityLines.filter((line) => line.startsWith(`task|${taskId}|`));
```

## Awaiting Clarification

Please let me know which direction you'd like me to take, and I'll proceed accordingly!
