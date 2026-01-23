# Questions - Plan Review

## Q1: Android Code - Similar Issue?

During my critique, I identified that iOS has this bug because it uses a local pattern instead of the shared pattern.

**Checked:** No Android package exists in the codebase yet (`packages/android` doesn't exist).

**Conclusion:** No action needed. This concern is not applicable.

---

## Q2: Comment Update Scope

I noticed the comment at line 5 of `link-extractor.ts` says:

```
Pattern: [[note-id]] where note-id is a UUID (full or compact format)
```

This should be updated to mention Base32 format as well.

**Question:** Should I update this comment as part of this PR, or is it already correct enough?

**Recommendation:** Update it - it's a one-line change that improves documentation accuracy.

## yes update

## Q3: Edge Case Testing Priority

Should I add an edge case test for adjacent links with mixed ID formats?

```
[[base32id]][[fulluuid]][[compactid]]
```

**Recommendation:** Yes, add to link-extractor tests - it's a quick win for coverage.

Agree?
yes
