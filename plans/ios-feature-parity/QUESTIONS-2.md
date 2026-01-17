# Phase 1 Follow-up Questions

## Question 4: Tags Panel (Still Unanswered)

You didn't answer where the tags panel should appear on iOS. Here are the options again:

**Options:**

1. **Fourth column** (iPad only - would be: Sidebar | Note List | Editor | Tags)
   - Pros: Similar to desktop, always visible on iPad
   - Cons: Not available on iPhone, takes screen space

2. **Bottom sheet/drawer** that slides up from bottom
   - Pros: Works on both iPhone and iPad, doesn't take permanent screen space
   - Cons: Hidden by default, requires user action to access

3. **Toolbar button** that presents a popover (iPad) or sheet (iPhone)
   - Pros: Platform-native, accessible from toolbar
   - Cons: Modal, covers other content

4. **Persistent panel** above the note list (like a filter bar)
   - Pros: Always visible, similar to desktop
   - Cons: Takes vertical space from note list

**My recommendation**: Option 3 (toolbar button with popover/sheet) - most iOS-native approach, works well on both iPhone and iPad.

**Your preference?**

## In the same panel the folder lives in, but at the bottom -- like Apple notes does.

## Question 6: iOS Breadcrumb Conventions

You asked: "what would it look like for ios conventions?"

**iOS Conventions for Breadcrumbs:**

1. **NavigationBar Title Approach** (Most Common):
   - Large title shows the current item (note title)
   - Subtitle shows the path in smaller text below
   - Example:
     ```
     My Important Note        ← Large title
     Home / Work / Projects   ← Subtitle in gray
     ```

2. **Inline Breadcrumb** (Less Common):
   - Single line with chevrons: `Home › Work › Projects › My Important Note`
   - Usually shown as subtitle or in a custom header view
   - Tappable components navigate to that level

3. **Custom Header View**:
   - Replace the standard nav title with a custom view
   - Can show icons, formatted text, tappable elements
   - More flexible but requires more code

**My recommendation**: Option 1 (Large title + subtitle) - most iOS-native, familiar to users, works with standard NavigationBar.

However, you said "Replace the title with the full path" - so I'll implement the full breadcrumb path (including note title) as a single tappable breadcrumb component in the navigation title area.

agree option 1
**Sound good?**

---

## iOS CI/Testing Clarification

**What I found:**

- iOS has `packages/ios/scripts/ci-local.sh` which runs:
  1. `xcodegen generate` (regenerate Xcode project)
  2. `xcodebuild` for iOS Simulator (Debug build)
  3. `xcodebuild test` (Unit tests)
  4. `xcodebuild` for Release (generic iOS)

**iOS CI equivalent to pnpm commands:**

```bash
# Desktop CI:
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test

# iOS CI:
./packages/ios/scripts/ci-local.sh
```

**My plan:**

- Run `./packages/ios/scripts/ci-local.sh` before committing (includes build + test)
- Test on both iPad and iPhone simulators as you requested
- SwiftLint may provide linting (I'll check if it's configured)

**Does this sound right?**
yes - if swiftlint is not configured, set it up
ios tests are a little light. and we don't have coverage nor coverage gates set up. Please add those
