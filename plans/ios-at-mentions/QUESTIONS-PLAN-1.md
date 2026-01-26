# Plan Critique - iOS @mentions

## 1. Ordering Issues Found

### Problem: Phase 3 depends on Phase 4

The current plan has Phase 3 (JS editor extensions) before Phase 4 (Swift bridge). However:

- **3.2 iOSAtMention** needs `getMentionUsers` Swift bridge (Phase 4.1) to fetch users
- **3.2 iOSAtMention** needs `showDatePicker` Swift bridge (Phase 4.2) for @date
- **3.4 iOSDateChip** needs `showDatePicker` Swift bridge (Phase 4.2) for click handling

**Recommendation**: Reorder to build Swift bridge handlers first, OR split Phase 3 into:

- 3.2a: Date keywords only (@today/@yesterday/@tomorrow) - no bridge needed
- 3.2b: User suggestions (after bridge exists)
- 3.2c: @date integration (after date picker bridge exists)

agree with reorder

### Problem: Styling too late for visual testing

Phase 5 (Styling) comes after all JS work. We won't be able to visually verify our work until late in the process.

**Recommendation**: Add basic CSS stubs early (in Phase 3) so we can see visual results as we build.

agree

## 2. Feedback Loop Optimization

**Current order gets testable at**: Phase 6 (too late)

**Proposed optimization** - Get testable sooner:

1. **First testable milestone**: Date keywords only
   - Add basic CSS for suggestion popup
   - Implement @today/@yesterday/@tomorrow (no bridge needed)
   - Can test end-to-end immediately

2. **Second testable milestone**: Date chips
   - Add DateChip extension
   - Add date-chip CSS
   - Can click YYYY-MM-DD dates (before picker is wired)

3. **Third testable milestone**: Native date picker
   - Add Swift bridge for date picker
   - Wire up @date and date chip clicks

4. **Fourth testable milestone**: User mentions
   - Add profile presence cache (Phase 1)
   - Add getMentionUsers bridge
   - Add user suggestions to AtMention

This gives us 4 testable milestones instead of 1 big bang.

make it so

## 3. Debug Tools Needed

### Missing from plan:

- [ ] Console logging strategy for JS ↔ Swift communication
- [ ] Way to inspect profile_presence_cache contents (for debugging sync)
- [ ] Test data setup (mock profile presence files for testing)

**Recommendation**: Add debug logging throughout, especially in bridge handlers.

agree

## 4. Missing Items

### 4.1 Profile Presence Refresh Trigger

**Question**: When should iOS refresh profile presence from SD files?

Options:

- On app launch only
- On each SD access
- Periodically (every N minutes)
- When SD is added/reconnected

Desktop does it via `profile-presence-manager.ts` which:

- Reads on startup
- Watches for file changes via fs watcher
- Re-reads periodically

**What approach for iOS?**

app launch, periodically, and when SDs added/reconnected

### 4.2 Handle Validation

The plan mentions "validation (alphanumeric + underscore)" but doesn't specify:

- Should handles be lowercase only?
- Max length?
- Should we prevent leading numbers?
- What about existing desktop validation rules?

**Need to check desktop validation and match it.**

What does desktop have here? I'd use its validation rules

### 4.3 Profile Presence File Writing

iOS currently writes its own profile presence, but with hardcoded values:

```swift
"user": "ios-user",
"username": UIDevice.current.name,
```

After adding user handle settings, we need to update this to use the actual username/handle from app_state.

**This is missing from the plan.**

## 5. Risk Assessment

| Risk                                           | Level  | Mitigation                                |
| ---------------------------------------------- | ------ | ----------------------------------------- |
| Profile presence cache sync with iCloud        | High   | Test thoroughly with iCloud-synced SDs    |
| Native date picker UX differences from desktop | Medium | Accept platform-appropriate behavior      |
| Onboarding flow complexity                     | Medium | Keep it optional, single screen           |
| JS bundle size increase                        | Low    | Date utilities are small                  |
| Breaking desktop imports                       | Low    | Test desktop after extracting shared code |

## 6. Recommendations

### Revised Phase Order

**Phase 1**: Foundation (keep as-is, but profile presence can be deferred)

- 1.1 Database schema only (no data yet)

**Phase 2**: User Handle Settings (keep as-is)

- Enables profile presence writing with real values

**Phase 3**: Basic @mentions (date keywords only)

- 3.1 Shared date utilities
- 3.2a AtMention with date keywords only (no bridge)
- 3.4a DateChip decoration (click does nothing yet)
- 3.5 Basic CSS for chips and popup
- **CHECKPOINT: Test date keywords**

**Phase 4**: Native UI bridges

- 4.2 Date picker bridge
- 4.3 Wire DateChip and @date to picker
- **CHECKPOINT: Test date picking**

**Phase 5**: User mentions

- 1.2 Profile presence reader (deferred from Phase 1)
- 4.1 getMentionUsers bridge
- 3.2b Add user suggestions to AtMention
- 3.3 MentionNode
- 4.4 Mention popover
- **CHECKPOINT: Test user mentions**

**Phase 6**: Polish & Integration

- Full styling pass
- Integration testing
- Edge case testing

**Phase 7**: Documentation

## Questions Before Finalizing

1. **Profile presence refresh**: When should iOS read presence files? (startup, periodic, on-access?)

startup, periodic, when (re)adding SDs

2. **Handle validation rules**: Should I check desktop validation and match it exactly?

YES

3. **Agree with revised phase order?** It prioritizes faster testable milestones.
   YES
