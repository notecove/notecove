# Issue: iOS Inter-Note Link Heading Scroll Not Working

**Discovered During**: Testing of Base32 ID fix (2026-01-23)

**Status**: Documented, not yet fixed

**Severity**: Medium - Links navigate but don't scroll to heading

---

## Problem Description

When tapping an inter-note link with a heading component (e.g., `[[note-id#h_heading]]`), iOS:

- ✅ Navigates to the correct note
- ❌ Does NOT scroll to the heading
- ❌ Does NOT highlight the heading

This affects **all ID formats** (Full UUID, Base32, Compact UUID), not just Base32.

---

## Root Cause

The iOS editor uses the default TipTap StarterKit `Heading` extension, which does NOT add `data-heading-id` attributes to heading HTML elements.

**Swift scroll code** (NoteEditorView.swift:1581-1601):

```swift
private func scrollToHeading(headingId: String) {
    let js = """
    (function() {
        const heading = document.querySelector('[data-heading-id="\(headingId)"]');
        if (heading) {
            heading.scrollIntoView({ behavior: 'smooth', block: 'start' });
            // ... highlight effect ...
        }
    })()
    """
    callJS(js)
}
```

This querySelector **fails** because heading elements don't have `data-heading-id` attributes.

**What HAS `data-heading-id`:**

- Link decoration `<span>` elements (used for click handling)

**What DOESN'T have `data-heading-id`:**

- Actual `<h1>`, `<h2>`, `<h3>` heading elements

---

## Why Desktop Works

Desktop uses a custom `CollapsibleHeading` extension that:

1. Extends the base Heading extension
2. Adds an `id` attribute that renders as `data-heading-id` in HTML
3. Generates/persists heading IDs when headings are created

**Location**: `/packages/desktop/src/renderer/src/components/EditorPanel/extensions/CollapsibleHeading.ts`

**Key code** (lines 92-102):

```typescript
// Persistent heading ID for anchor navigation
id: {
  default: null,
  parseHTML: (element: HTMLElement) => element.getAttribute('data-heading-id'),
  renderHTML: (attributes: Record<string, unknown>) => {
    if (!attributes['id']) {
      return {};
    }
    return { 'data-heading-id': attributes['id'] as string };
  },
}
```

---

## Proposed Solution

### Option 1: Port CollapsibleHeading to iOS (Recommended)

**Pros:**

- Reuses proven desktop code
- Provides heading IDs for future features (TOC, outline view, etc.)
- Enables heading collapse feature on iOS (bonus feature)
- Consistent behavior across platforms

**Cons:**

- Larger change (but well-tested on desktop)
- Need to handle heading ID generation on iOS

**Implementation:**

1. Port `CollapsibleHeading` extension to `ios-editor.ts`
2. Add heading ID generation logic (reuse from desktop)
3. Configure StarterKit to use CollapsibleHeading instead of default Heading
4. Rebuild iOS editor bundle
5. Test heading scroll functionality

### Option 2: Minimal Custom Heading Extension

**Pros:**

- Smaller change
- Just adds heading ID support without collapse feature

**Cons:**

- Need to write new code instead of reusing desktop
- Miss out on collapse feature
- Still need heading ID generation logic

**Implementation:**

1. Create minimal Heading extension with just `id` attribute
2. Add heading ID generation
3. Configure in ios-editor.ts
4. Rebuild and test

---

## Files to Modify

| File                                       | Change                                              |
| ------------------------------------------ | --------------------------------------------------- |
| `packages/shared/src/ios-editor.ts`        | Import/configure CollapsibleHeading extension       |
| `packages/shared/src/utils/id-utils.ts`    | Add `generateHeadingId()` if not already shared     |
| `packages/shared/scripts/build-ios-editor` | Rebuild bundle                                      |
| iOS app                                    | Clean build, test heading scroll                    |
| Tests                                      | Add tests for heading ID generation and persistence |

---

## Related Code

**Desktop heading extension**: `packages/desktop/src/renderer/src/components/EditorPanel/extensions/CollapsibleHeading.ts`

**Heading ID generation**: `packages/shared/src/utils/heading-extractor.ts:17-21`

```typescript
export function generateHeadingId(): string {
  const randomBytes = crypto.getRandomValues(new Uint8Array(6));
  return (
    'h_' +
    btoa(String.fromCharCode(...randomBytes))
      .replace(/[+/=]/g, '')
      .substring(0, 8)
  );
}
```

**iOS scroll handler**: `packages/ios/NoteCove/Views/NoteEditorView.swift:1580-1601`

---

## Testing Checklist

When fixing this issue:

- [ ] Heading IDs are generated for new headings
- [ ] Heading IDs persist across saves/loads
- [ ] Tapping `[[note-id#h_heading]]` scrolls to heading
- [ ] Same-note links `[[#h_heading]]` scroll to heading
- [ ] Heading highlight animation works
- [ ] Heading IDs don't conflict or duplicate
- [ ] Desktop heading IDs compatible with iOS (if applicable)
- [ ] All existing heading tests still pass

---

## Priority

**Medium** - Links work for navigation, just missing the scroll-to-heading UX improvement.

Can be addressed in a separate PR after the Base32 ID fix is merged.
