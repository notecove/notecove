# iOS @mentions Implementation - Questions

## Context Summary

After analyzing the codebase, here's what I've learned:

### Desktop Implementation (what we're porting)

The desktop @mentions feature consists of:

1. **AtMention Extension** (`packages/desktop/src/.../extensions/AtMention.ts`)
   - Triggers on `@` character
   - Shows two types of suggestions:
     - **Date keywords**: @today, @yesterday, @tomorrow, @date
     - **User mentions**: From profile presence cache
   - Uses TipTap's `Suggestion` API
   - Renders via React component (`AtSuggestionList.tsx`)

2. **MentionNode Extension** (`packages/desktop/src/.../extensions/MentionNode.ts`)
   - Atomic inline node for user mentions
   - Stores: profileId, handle, displayName
   - Renders as chip with display name visible
   - Hidden handle text for searchability

3. **DateChip Extension** (`packages/desktop/src/.../extensions/DateChip.ts`)
   - Decoration plugin (doesn't modify document structure)
   - Finds YYYY-MM-DD patterns and makes them clickable
   - Click opens date picker

4. **User Fetching** (`packages/desktop/src/main/ipc/handlers/misc-handlers.ts`)
   - Gets current user from app state (username, userHandle)
   - Gets other users from `profile_presence_cache` table in database

### iOS Current State

1. **Editor Architecture**
   - WebView-based TipTap editor
   - Code in `packages/shared/src/ios-editor.ts` (bundled into `ios-editor-bundle.js`)
   - Already has similar autocomplete for `[[` inter-note links (full implementation exists!)
   - Uses pure JS/DOM for suggestion popup (no React)

2. **Swift ↔ JS Bridge**
   - Messages via `webkit.messageHandlers.noteCove.postMessage()`
   - Promise-based Swift request system already exists (`swiftRequest<T>()`)
   - Current bridge handlers: `searchNotesForAutocomplete`, `getHeadingsForNote`, etc.

3. **Database**
   - iOS **does not** have `profile_presence_cache` table
   - iOS **does** have `app_state` table (for current user's username/handle if set)
   - Profile presence is written to SD but not cached in database

4. **Existing Styles**
   - `ios-editor.html` has styles for link chips, hashtags, etc.
   - **Missing**: `.mention-chip`, `.date-chip` styles

---

## Questions

### 1. Scope: Date Picker UI for @date

Desktop has a React-based `DatePickerDialog` that appears when user selects "@date" from the list. This shows a calendar with quick buttons (Today, Tomorrow).

**Options for iOS:**

- **Option A**: Implement date picker purely in JS/HTML within the WebView (simpler, self-contained)
- **Option B**: Bridge to native iOS UIDatePicker (better native feel, more work)
- **Option C**: Skip @date for now, only support @today/@yesterday/@tomorrow (simplest)

**Which approach do you prefer?**

B

### 2. User Mentions: Profile Presence Cache

Desktop relies on `profile_presence_cache` table to show other users from shared SDs. iOS currently:

- Writes profile presence files to SDs
- Does NOT read/cache profile presence from other users

**Options:**

- **Option A**: Add full profile presence caching to iOS (read presence files, populate database) - matches desktop
- **Option B**: Only support current user mentions for now (simpler initial implementation)
- **Option C**: Skip user mentions entirely for v1, only do date keywords

**Which approach do you prefer?**

A

### 3. User Handle Setup

For user mentions to work, users need to set their @handle. Desktop has this in Settings.

**Does iOS currently have a way to set username/handle in settings?** If not, should this be part of this feature or a separate feature?

yes, this should be added -- also to the onboarding wizard

### 4. MentionNode Click Behavior

On desktop, clicking a mention chip shows a popover with user info and "Find notes mentioning this person".

**Options for iOS:**

- **Option A**: Implement popover (would need new Swift bridge + UI)
- **Option B**: Just make mention chips display-only for now (no click action)
- **Option C**: On tap, trigger search for notes mentioning that user

**Which approach do you prefer?**

A

### 5. Website Documentation

This adds @mentions to iOS. Should this be added to the iOS feature documentation? (Currently iOS features may not be fully documented on website.)

## yes

## Shared Code Opportunities

Based on my analysis, here's what can be reused:

### Directly Reusable (copy or share)

- Date keyword logic: `getDateKeywords()`, `resolveDateKeyword()` from AtMention.ts
- Date pattern regex: `DATE_PATTERN` from DateChip.ts
- Data structures: `AtSuggestionItem`, `MentionNodeAttributes`, etc.

### Pattern Reusable (adapt for iOS)

- Suggestion popup pattern from existing `iOSLinkAutocomplete` in ios-editor.ts
- Pure JS/DOM popup rendering (already implemented for link autocomplete)
- Swift bridge request/response pattern

### Need iOS-Specific Implementation

- Native date picker (if going Option B for Q1)
- Profile presence cache reading (if going Option A for Q2)
- CSS styles for `.mention-chip`, `.date-chip`
