# Questions: Closed Source License Change

## Findings

I've identified the following locations that reference Apache 2.0 licensing or open source status:

### Files to Modify

1. **LICENSE file** - You mentioned you've deleted this, but it still exists on disk. May need to `git rm` it.

2. **package.json files** (license field):
   - `/package.json` - line 7: `"license": "Apache-2.0"`
   - `/packages/desktop/package.json` - line 7: `"license": "Apache-2.0"`
   - `/packages/shared/package.json` - No license field (already okay)

3. **AboutWindow.tsx** - lines 58-59, 138-147:
   - Links to Apache 2.0 license URL
   - Displays "Licensed under Apache 2.0"

4. **AboutWindow.test.tsx** - lines 106-127:
   - Tests that check for "Apache 2.0" text
   - Tests license link click behavior

5. **website/index.md** - lines 13-14, 50, 89-91:
   - "View on GitHub" button with link
   - "Open Source: Apache 2.0 licensed, community-driven development"
   - License section footer with GitHub link

6. **website/features/index.md** - lines 112, 220, 227:
   - "Open source (Apache 2.0 license)" under Privacy & Control
   - "Open Source" row in feature comparison table showing "✅"
   - "Contribute to NoteCove" GitHub link

7. **website/.vitepress/config.ts** - lines 99-100, 103-104:
   - Commented GitHub social link
   - Footer message: "Released under the Apache 2.0 License."

---

## Questions

### 1. License Notice Wording

For closed-source alpha software, common approaches include:

**Option A - "Proprietary"**:

```
Proprietary Software
© 2025 Drew Csillag. All rights reserved.
```

**Option B - "All Rights Reserved" (simpler)**:

```
© 2025 Drew Csillag. All rights reserved.
```

**Option C - "Pre-Release / Alpha Notice"**:

```
© 2025 Drew Csillag. All rights reserved.
This is pre-release software. Commercial license terms pending.
```

Which approach do you prefer for the About dialog and website footer?

B and it should be 2026 (it's january 18,2026 today)

### 2. GitHub Links

The website has several references to GitHub:

- "View on GitHub" hero button
- "Contribute to NoteCove" link in features
- GitHub link in installation guide
- Commented GitHub social link in nav

Should these:

- A) Be removed entirely (since it's now closed source)?
- B) Be kept as-is (if the repo will remain public but read-only)?
- C) Be replaced with something else (e.g., a contact link)?

A

### 3. Feature Comparison Table

The features page has a "Open Source" row comparing NoteCove favorably to competitors. Since NoteCove will no longer be open source:

- A) Remove the "Open Source" row entirely
- B) Keep it but change NoteCove's value from ✅ to ❌

A

### 4. LICENSE File

You mentioned deleting the LICENSE file. Should I:

- A) Create a simple proprietary notice file in its place
- B) Leave no LICENSE file (typical for closed-source)
- C) Create a COPYRIGHT file instead

C

### 5. README.md License Section

The README currently says "Apache License 2.0 - See LICENSE for details." Should this:

- A) Be removed entirely
- B) Be replaced with a copyright/proprietary notice

B
