# Feature Implementation Plan: Closed Source License

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md)

## Summary

Remove all Apache 2.0 / open source references and replace with closed-source copyright notices.

**Copyright notice format:**

```
© 2026 Drew Csillag. All rights reserved.
```

---

## Tasks

### 1. LICENSE File Handling

- [x] 🟩 `git rm LICENSE` to properly remove the file
- [x] 🟩 Create `COPYRIGHT` file with proprietary notice
- [x] 🟩 Update PLAN.md

### 2. Package.json Files

- [x] 🟩 Update `/package.json` - change `"license": "Apache-2.0"` to `"license": "UNLICENSED"`
- [x] 🟩 Update `/packages/desktop/package.json` - same change
- [x] 🟩 Update PLAN.md

### 3. About Dialog (Desktop App)

- [x] 🟩 Update `AboutWindow.tsx`:
  - Remove `handleLicenseClick` function
  - Change copyright year to 2026
  - Replace "Licensed under Apache 2.0" link with "All rights reserved."
- [x] 🟩 Update `AboutWindow.test.tsx`:
  - Update test for copyright notice (2026)
  - Remove test for license link click
  - Update test that checks for license text
- [x] 🟩 Update PLAN.md

### 4. README.md

- [x] 🟩 Replace "License" section with copyright notice
- [x] 🟩 Ensure development setup instructions remain (for future reference)
- [x] 🟩 Update PLAN.md

### 5. Website - Main Page (index.md)

- [x] 🟩 Remove "View on GitHub" hero button
- [x] 🟩 Remove "Open Source" bullet from "Why NoteCove?" section
- [x] 🟩 Replace "License" section with copyright notice
- [x] 🟩 Update PLAN.md

### 6. Website - Features Page (features/index.md)

- [x] 🟩 Remove "Open source (Apache 2.0 license)" from Privacy & Control section
- [x] 🟩 Remove "Open Source" row from feature comparison table
- [x] 🟩 Remove "Contribute to NoteCove" GitHub link from Next Steps
- [x] 🟩 Update PLAN.md

### 7. Website - Config (config.ts)

- [x] 🟩 Update footer message from "Released under the Apache 2.0 License." to "© 2026 Drew Csillag. All rights reserved."
- [x] 🟩 Remove commented GitHub social link (cleanup)
- [x] 🟩 Update PLAN.md

### 8. Website - Installation Guide

- [x] 🟩 Remove "Development Setup" section entirely from `/website/guide/installation.md`
- [x] 🟩 Keep only System Requirements, Cloud Storage Setup, and Troubleshooting sections
- [x] 🟩 Update PLAN.md

### 9. Final Verification

- [x] 🟩 Run `grep -ri "apache\|open.source" --include="*.md" --include="*.ts" --include="*.tsx" --include="*.json"` to verify no remaining references
  - Remaining references only in `olddocs/` (historical) and `plans/` (documenting this change)
- [x] 🟩 Run tests to ensure nothing broke - AboutWindow tests all pass (9/9)
- [x] 🟩 Update PLAN.md to 100%

---

## Deferred Items

None

---

## Notes

- The `pnpm-lock.yaml` contains "Apache" references from dependencies - these are fine and should not be modified
- Internal code comments mentioning "source" (like `source_note_id`) are unrelated and should not be changed
