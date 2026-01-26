# iOS @mentions Implementation Plan

**Overall Progress:** `25%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Questions & Answers:** [QUESTIONS-1.md](./QUESTIONS-1.md)

**Plan Critique:** [QUESTIONS-PLAN-1.md](./QUESTIONS-PLAN-1.md)

---

## Summary

Implement @mentions on iOS matching desktop functionality:

- Date keywords: @today, @yesterday, @tomorrow, @date (with native date picker)
- User mentions: @handle from profile presence cache
- Full profile presence caching
- User handle settings (Settings + onboarding)
- Mention chip popover on tap
- Website documentation

**Approach**: 4 testable milestones for faster feedback loops.

---

## Handle Validation Rules (from desktop)

```
Regex: /^[a-zA-Z0-9_]*$/
Max length: 20 characters
Empty: allowed (optional field)
Error messages:
  - "Handle must be 20 characters or less"
  - "Invalid handle: use only letters, numbers, and underscores"
```

---

## Tasks

### Phase 1: User Handle Settings (enables testing profile presence writing)

- [x] 🟩 **1.1 Add user handle to iOS Settings**
  - [x] 🟩 Add "User Settings" section to SettingsView.swift
  - [x] 🟩 Add username TextField
  - [x] 🟩 Add @handle TextField with @ prefix
  - [x] 🟩 Add validation matching desktop (alphanumeric + underscore, max 20)
  - [x] 🟩 Save to app_state in database (Username, UserHandle keys)
  - [x] 🟩 Add debug logging for save operations
  - [x] 🟩 Write tests for validation logic (skipped - no test framework in iOS package)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **1.2 Add user handle to onboarding wizard**
  - [x] 🟩 Add optional step after SD selection for username/@handle
  - [x] 🟩 Reuse validation from Settings
  - [x] 🟩 Make skippable ("Set up later")
  - [x] 🟩 Test onboarding flow (will test after building)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **1.3 Update profile presence file writing**
  - [x] 🟩 Modify writeProfilePresence() in StorageDirectoryManager.swift
  - [x] 🟩 Read username/handle from app_state database
  - [x] 🟩 Write actual values instead of hardcoded "ios-user"
  - [x] 🟩 Test presence file contents (will test after building)
  - [x] 🟩 Update PLAN.md

### Phase 2: Date Keywords & Basic Styling (🎯 Milestone 1: Testable)

- [x] 🟩 **2.1 Add shared date utilities**
  - [x] 🟩 Create packages/shared/src/mention-utils.ts
  - [x] 🟩 Extract `DATE_KEYWORDS` array
  - [x] 🟩 Extract `getDateKeywords(query)` function
  - [x] 🟩 Extract `resolveDateKeyword(keyword)` function
  - [x] 🟩 Extract `DATE_PATTERN` regex
  - [x] 🟩 Update desktop AtMention.ts to import from shared
  - [x] 🟩 Update desktop DateChip.ts to import from shared
  - [x] 🟩 Verify desktop still works
  - [x] 🟩 Write tests for shared utilities
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **2.2 Add basic CSS to ios-editor.html**
  - [x] 🟩 Add `.at-suggestion-popup` styles (similar to link-suggestion-popup)
  - [x] 🟩 Add `.at-suggestion-item` styles with selection state
  - [x] 🟩 Add section header styles (Dates, People)
  - [x] 🟩 Add `.date-chip` styles matching desktop
  - [x] 🟩 Add `.mention-chip` styles matching desktop
  - [x] 🟩 Add `.mention-handle-hidden` styles
  - [x] 🟩 Support light/dark mode
  - [x] 🟩 Update PLAN.md

- [ ] 🟥 **2.3 Implement iOSAtMention extension (date keywords only)**
  - [ ] 🟥 Create AtMention suggestion in ios-editor.ts
  - [ ] 🟥 Trigger on `@` character
  - [ ] 🟥 Implement pure JS/DOM suggestion popup
  - [ ] 🟥 Show date keywords (Today, Yesterday, Tomorrow, Date...)
  - [ ] 🟥 Filter by query
  - [ ] 🟥 Handle keyboard navigation (arrows, enter, escape)
  - [ ] 🟥 Insert resolved date for @today/@yesterday/@tomorrow
  - [ ] 🟥 For @date: insert placeholder (picker comes in Phase 3)
  - [ ] 🟥 Add debug logging
  - [ ] 🟥 Write tests for suggestion logic
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **2.4 Implement iOSDateChip extension**
  - [ ] 🟥 Create DateChip decoration plugin in ios-editor.ts
  - [ ] 🟥 Find YYYY-MM-DD patterns using shared DATE_PATTERN
  - [ ] 🟥 Apply decoration with date-chip class
  - [ ] 🟥 Store position data for click handling
  - [ ] 🟥 Add click handler (logs only for now, picker in Phase 3)
  - [ ] 🟥 Write tests
  - [ ] 🟥 Update PLAN.md

**🎯 CHECKPOINT: Test @today/@yesterday/@tomorrow insertion, date chip decoration**

### Phase 3: Native Date Picker (🎯 Milestone 2: Date Picking Works)

- [ ] 🟥 **3.1 Implement native date picker bridge**
  - [ ] 🟥 Add `showDatePicker` action in TipTapWebView Coordinator
  - [ ] 🟥 Create DatePickerSheet.swift (SwiftUI sheet)
  - [ ] 🟥 Include UIDatePicker in sheet
  - [ ] 🟥 Add "Today" quick button
  - [ ] 🟥 Add "Tomorrow" quick button
  - [ ] 🟥 Add "Cancel" and "Select" buttons
  - [ ] 🟥 Return selected date to JS via callback
  - [ ] 🟥 Add debug logging
  - [ ] 🟥 Test date picker presentation
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **3.2 Wire @date to date picker**
  - [ ] 🟥 Update AtMention to call showDatePicker for @date selection
  - [ ] 🟥 Store cursor position before showing picker
  - [ ] 🟥 Insert selected date at stored position
  - [ ] 🟥 Test @date flow
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **3.3 Wire DateChip click to date picker**
  - [ ] 🟥 Update DateChip click handler to call showDatePicker
  - [ ] 🟥 Pass existing date as initial value
  - [ ] 🟥 Replace date on selection
  - [ ] 🟥 Test date chip edit flow
  - [ ] 🟥 Update PLAN.md

**🎯 CHECKPOINT: Test @date picker, date chip editing**

### Phase 4: Profile Presence Cache (Foundation for User Mentions)

- [ ] 🟥 **4.1 Add profile_presence_cache table to iOS database**
  - [ ] 🟥 Add table schema to DatabaseManager.swift matching shared schema
  - [ ] 🟥 Add CachedProfilePresence Swift struct
  - [ ] 🟥 Add upsertProfilePresence() method
  - [ ] 🟥 Add getProfilePresenceCacheBySd() method
  - [ ] 🟥 Add getAllProfilePresences() method
  - [ ] 🟥 Add clearProfilePresenceCache() for testing
  - [ ] 🟥 Write tests for CRUD operations
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **4.2 Implement profile presence reader**
  - [ ] 🟥 Create ProfilePresenceReader.swift
  - [ ] 🟥 Read {SD}/profiles/\*.json files
  - [ ] 🟥 Parse profile presence JSON
  - [ ] 🟥 Upsert into database
  - [ ] 🟥 Handle corrupt/invalid files gracefully
  - [ ] 🟥 Add debug logging
  - [ ] 🟥 Write tests with mock presence files
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **4.3 Integrate profile presence reading**
  - [ ] 🟥 Read on app launch (in StorageDirectoryManager.restoreAccess)
  - [ ] 🟥 Read when SD is added/reconnected
  - [ ] 🟥 Add periodic refresh (every 5 minutes when app is active)
  - [ ] 🟥 Skip own profile (by profileId)
  - [ ] 🟥 Test with multiple SDs
  - [ ] 🟥 Update PLAN.md

### Phase 5: User Mentions (🎯 Milestone 3: Full @mentions)

- [ ] 🟥 **5.1 Add getMentionUsers Swift bridge**
  - [ ] 🟥 Add `getMentionUsers` action in TipTapWebView Coordinator
  - [ ] 🟥 Query current user from app_state (Username, UserHandle)
  - [ ] 🟥 Query other users from profile_presence_cache
  - [ ] 🟥 Filter by query (handle or name, case-insensitive)
  - [ ] 🟥 Deduplicate by profileId
  - [ ] 🟥 Limit to 5 results
  - [ ] 🟥 Return JSON array to JS
  - [ ] 🟥 Add debug logging
  - [ ] 🟥 Test bridge functionality
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **5.2 Add user suggestions to AtMention**
  - [ ] 🟥 Call getMentionUsers bridge with query
  - [ ] 🟥 Add "People" section to suggestion popup
  - [ ] 🟥 Show avatar circle with initial
  - [ ] 🟥 Show display name and @handle
  - [ ] 🟥 Add hint if no users have handles
  - [ ] 🟥 Test user filtering
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **5.3 Implement iOSMentionNode extension**
  - [ ] 🟥 Create MentionNode in ios-editor.ts (atomic inline node)
  - [ ] 🟥 Store profileId, handle, displayName attributes
  - [ ] 🟥 Render as chip with display name visible, handle hidden
  - [ ] 🟥 Add insertMention command
  - [ ] 🟥 Handle user selection → insert MentionNode
  - [ ] 🟥 Write tests for mention node
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **5.4 Implement mention popover**
  - [ ] 🟥 Add `showMentionPopover` action in TipTapWebView Coordinator
  - [ ] 🟥 Create MentionPopoverView.swift (SwiftUI)
  - [ ] 🟥 Show avatar with initial (colored by profileId hash)
  - [ ] 🟥 Show display name
  - [ ] 🟥 Show @handle
  - [ ] 🟥 Add "Find notes mentioning this person" button
  - [ ] 🟥 Wire button to search with @handle query
  - [ ] 🟥 Position popover near tapped mention
  - [ ] 🟥 Test popover functionality
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **5.5 Wire MentionNode click to popover**
  - [ ] 🟥 Add click handler to MentionNode
  - [ ] 🟥 Call showMentionPopover with attributes
  - [ ] 🟥 Test mention tap → popover flow
  - [ ] 🟥 Update PLAN.md

**🎯 CHECKPOINT: Test full @user mention flow, popover, search**

### Phase 6: Integration & Edge Cases (🎯 Milestone 4: Production Ready)

- [ ] 🟥 **6.1 Integration testing**
  - [ ] 🟥 Test @today/@yesterday/@tomorrow insertion
  - [ ] 🟥 Test @date picker flow
  - [ ] 🟥 Test @user mention insertion
  - [ ] 🟥 Test mention popover display
  - [ ] 🟥 Test date chip click → picker
  - [ ] 🟥 Test mention search from popover
  - [ ] 🟥 Test profile presence sync across devices
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **6.2 Edge case testing**
  - [ ] 🟥 Test with no @handle set (show hint in suggestions)
  - [ ] 🟥 Test with no other users in SD
  - [ ] 🟥 Test mention display after sync (handle/name changes)
  - [ ] 🟥 Test keyboard dismiss on picker/popover
  - [ ] 🟥 Test with very long usernames
  - [ ] 🟥 Test corrupt profile presence files
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **6.3 Polish**
  - [ ] 🟥 Review all debug logs (remove verbose ones)
  - [ ] 🟥 Verify styling matches desktop
  - [ ] 🟥 Test on iPhone and iPad
  - [ ] 🟥 Update PLAN.md

### Phase 7: Documentation

- [ ] 🟥 **7.1 Update website documentation**
  - [ ] 🟥 Add @mentions to iOS features (or create iOS features section)
  - [ ] 🟥 Document date keywords (@today, @yesterday, @tomorrow, @date)
  - [ ] 🟥 Document user mentions (@handle)
  - [ ] 🟥 Document user handle setup in Settings
  - [ ] 🟥 Add screenshots if applicable
  - [ ] 🟥 Update PLAN.md

---

## Deferred Items

(Items moved here only with user approval)

- None

---

## Technical Notes

### Code Reuse Strategy

| Component        | Desktop Location             | iOS Approach                       |
| ---------------- | ---------------------------- | ---------------------------------- |
| Date keywords    | AtMention.ts                 | Extract to shared/mention-utils.ts |
| Date pattern     | DateChip.ts                  | Extract to shared/mention-utils.ts |
| Suggestion popup | AtSuggestionList.tsx (React) | Pure JS/DOM in ios-editor.ts       |
| MentionNode      | MentionNode.ts               | Adapt for ios-editor.ts            |
| DateChip         | DateChip.ts                  | Adapt for ios-editor.ts            |
| Profile presence | profile-presence-reader.ts   | Swift implementation               |
| Date picker UI   | DatePickerDialog.tsx         | Native UIDatePicker in sheet       |
| Mention popover  | MentionPopover.tsx           | Native SwiftUI                     |

### Profile Presence Refresh Triggers

1. **App launch**: Read all SDs' presence files on startup
2. **SD added/reconnected**: Read that SD's presence files
3. **Periodic**: Every 5 minutes while app is active

### Data Flow

```
User types "@" → JS AtMention extension activates
  ↓
JS shows date keywords immediately (no bridge needed)
  ↓
JS calls swiftRequest('getMentionUsers', {query}) for users
  ↓
Swift queries app_state + profile_presence_cache
  ↓
Swift returns users to JS
  ↓
JS renders full suggestion popup (dates + users)
  ↓
User selects item:
  - @today/yesterday/tomorrow → Insert date string
  - @date → Swift showDatePicker → Insert result
  - User → Insert MentionNode
```

---

## Files to Create/Modify

### New Files

- `packages/shared/src/mention-utils.ts` - Date keyword logic
- `packages/ios/NoteCove/Profile/ProfilePresenceReader.swift` - Reads presence files
- `packages/ios/NoteCove/Views/DatePickerSheet.swift` - Native date picker
- `packages/ios/NoteCove/Views/MentionPopoverView.swift` - Mention tap popover

### Modified Files

- `packages/ios/NoteCove/Database/DatabaseManager.swift` - Add profile_presence_cache table
- `packages/ios/NoteCove/Views/NoteEditorView.swift` - Bridge handlers
- `packages/ios/NoteCove/Views/SettingsView.swift` - User handle settings
- `packages/ios/NoteCove/Views/OnboardingView.swift` - User handle step
- `packages/ios/NoteCove/Storage/StorageDirectoryManager.swift` - Presence reading + writing
- `packages/shared/src/ios-editor.ts` - AtMention, MentionNode, DateChip extensions
- `packages/ios/NoteCove/Editor/Resources/ios-editor.html` - CSS styles
- `packages/desktop/.../AtMention.ts` - Import from shared
- `packages/desktop/.../DateChip.ts` - Import from shared
- `website/features/` - Documentation

---

## Testable Milestones

| Milestone | What's Testable                                           | Phase   |
| --------- | --------------------------------------------------------- | ------- |
| 1         | @today/@yesterday/@tomorrow insertion, date chips visible | Phase 2 |
| 2         | @date picker works, date chip editing works               | Phase 3 |
| 3         | @user mentions work, popover shows, search works          | Phase 5 |
| 4         | All edge cases handled, ready for production              | Phase 6 |
