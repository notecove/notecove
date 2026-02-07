# iOS Deletion Discovery

Implement a mechanism on iOS to discover and apply permanent deletions made by other instances (like desktop). When desktop permanently deletes a note or task, iOS should detect this by reading the deletion logs and remove the item from its local database.

## Context

This feature was identified while working on the "Show deleted tasks in iOS Recently Deleted view" task. When testing permanent task deletion on desktop, the deletion did not sync to iPad because iOS lacks a deletion discovery mechanism.

## Related Work

- Branch `fix-task-crdt-persistence` has changes for iOS Recently Deleted view that should be completed after this feature
