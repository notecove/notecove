# iOS Comments Feature

## Goal

Implement inline comments on iOS, allowing users to highlight text and add threaded comments that sync with the desktop app via CRDT.

## Background

The desktop app has a comments system that:

- Allows highlighting text and adding comments
- Stores comments as CRDT data alongside the note
- Supports threaded replies
- Tracks comment author, timestamp, and resolved state

iOS currently has no comments support - Phase 5.4 was deferred because it requires substantial infrastructure work.

## Requirements

### Core Functionality

1. **View existing comments** - Display comments created on desktop
2. **Add new comments** - Highlight text and create comment threads
3. **Reply to comments** - Add replies to existing threads
4. **Resolve comments** - Mark comment threads as resolved
5. **Sync with desktop** - CRDT-based sync for bidirectional editing

### UI/UX

- Comment highlights visible in editor (subtle background color)
- Tap highlight to view/reply to comment
- Comment panel/sheet for viewing all comments
- Visual distinction for resolved vs active comments
- Author attribution (instance ID → display name mapping)

### Technical

- Database table for local comment caching
- CRDT operations for comment create/update/delete
- Integration with existing ios-bridge.ts
- Proper activity log entries for comment operations

## Desktop Reference

Look at the desktop implementation for guidance:

- `packages/desktop/src/renderer/src/components/EditorPanel/` - Comment UI components
- `packages/shared/src/database/schema.ts` - Comment-related tables
- `packages/shared/src/crdt/` - CRDT operations for comments

## Implementation Considerations

1. **CRDT Structure** - How are comments stored in Y.Doc?
2. **Database Schema** - What tables exist for comments on desktop?
3. **Sync Flow** - How do comments sync via activity logs?
4. **TipTap Extensions** - What extensions handle comment marks/highlights?
5. **iOS UI** - Sheet vs popover vs inline for comment display?

## Out of Scope

- Comment notifications/mentions
- Comment search
- Export comments to external formats

## Success Criteria

- [ ] Comments from desktop visible on iOS
- [ ] Can create new comments on iOS
- [ ] Can reply to existing comments
- [ ] Can resolve/unresolve comments
- [ ] Comments created on iOS sync to desktop
- [ ] Concurrent edits merge correctly via CRDT
