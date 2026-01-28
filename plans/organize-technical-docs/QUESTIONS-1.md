# Questions - Round 1

## Document Classification

### Question 1: tiptap-yjs-compatibility.md

This document is dated Oct 2025 (Phase 2.3) and contains research findings about TipTap+Yjs integration. The work described has been completed and implemented.

**Is this a keeper or historical artifact?**

Options:

- **Keep as ADR**: Treat it as architectural decision documentation (why we chose TipTap+Yjs)
- **Archive/Ditch**: It's historical research, implementation is done, not needed as reference
- **Keep but mark as historical**: Keep but add frontmatter indicating it's a historical research doc

My recommendation: This feels like phase research rather than an ongoing architectural decision that future sessions need to reference. I'd lean toward ditching it or archiving it separately from ADRs.

ditch it

### Question 2: yjs-sync-architecture.md

You mentioned moving `website/technical_documents/yjs-sync-architecture.md` to ADR, but I don't see this file in the technical_documents directory.

**Does this file exist? If so, where is it?**

- Maybe it was already moved?
- Maybe it was renamed?
- Maybe it's in a different location?

It should be in git history somewhere. It was supposed to be in the ADR directory (I think I may have moved it), or it may have been originally in the location I told you. So it's got to be in a git commit somewhere. Hopefully you can find it. you spent about an hour writing the thing.

## ADR Structure

### Question 3: ADR Directory Structure

I don't see an existing ADR directory. Should I create one? If so:

**What structure do you want?**

Option A - Flat structure:

```
ADR/
  storage-format-design.md
  storage-supplemental.md
  cross-sd-move-state-machine.md
  ipc-protocol.md
```

Option B - Numbered ADRs (classic ADR format):

```
ADR/
  0001-storage-format-design.md
  0002-cross-sd-move-state-machine.md
  0003-ipc-protocol.md
  README.md (index)
```

Option C - Categorized:

```
ADR/
  storage/
    format-design.md
    supplemental.md
  architecture/
    cross-sd-move-state-machine.md
  integration/
    ipc-protocol.md
  README.md (index)
```

My recommendation: Option C (categorized) seems most maintainable as the project grows, but I'm open to your preference.

Agree - C

I have one in another directory where I nailed down storage tenets and have an audit and fixup claude working on things.

### Question 4: ADR Frontmatter

Should I add ADR-style frontmatter to documents when moving them? Example:

```markdown
---
status: active | superseded | deprecated
date: YYYY-MM-DD
tags: [storage, crdt, yjs]
---
```

YES

## CLAUDE.md Updates

### Question 5: ADR Reference Strategy

You want CLAUDE.md to instruct future sessions to read relevant ADRs "only when applicable, and if they're not sure, use a subagent to figure it out."

**Proposed approach:**

Add a section to CLAUDE.md like:

```markdown
## Architecture Decision Records (ADRs)

When working on features or fixing bugs, you may need context from our ADRs:

- **Storage-related work** (CRDT, sync, file formats): Read `ADR/storage/`
- **Cross-SD operations** (move, copy): Read `ADR/architecture/cross-sd-move-state-machine.md`
- **IPC/Electron work**: Read `ADR/integration/ipc-protocol.md`

**When to read ADRs:**

- If you're modifying storage layer code
- If you're working on multi-instance sync
- If you're changing IPC protocol
- If you're unsure whether your work touches these areas, spawn an Explore subagent to determine which ADRs are relevant

**When NOT to read ADRs:**

- UI-only changes (unless they affect IPC calls)
- Simple bug fixes in isolated components
- Test-only changes
```

Does this approach work for you? Any adjustments needed?

That sounds right
