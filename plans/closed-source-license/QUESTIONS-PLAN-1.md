# Plan Critique Questions

## Issue: Installation Guide Assumes Open Source Model

The `/website/guide/installation.md` has a "Development Setup" section that begins with:

```bash
git clone https://github.com/notecove/notecove.git
```

This entire section assumes users will clone from a public GitHub repo and build from source. With closed source, this workflow doesn't apply.

**Options:**

A) **Remove the Development Setup section entirely** - Leave only the "System Requirements" and "Cloud Storage Setup" sections. The guide would just describe requirements, with installation instructions to be added later when you have a distribution method (TestFlight, direct download, etc.)

B) **Replace with placeholder** - Replace the Development Setup section with "Installation packages coming soon" or similar.

C) **Keep it as-is for now** - If you're still distributing alpha builds to testers who build from source (but from a private repo or zip file), we could just remove the GitHub URL but keep the build instructions.

Which approach?

A -- though put it in the top-level readme for future me when I set it up on another machine
---

## Minor Items (No Action Needed Unless You Disagree)

1. **Ordering is fine** - Tasks are independent and can be done in any order. Tests are updated alongside components.

2. **Feedback loop** - We can test the About dialog changes quickly by running the desktop app. Website changes require a build but are straightforward.

3. **Risk is low** - These are text/config changes, not logic changes. Test updates will catch regressions.
