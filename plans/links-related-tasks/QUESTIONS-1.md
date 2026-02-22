# Questions - Round 1

## Relevant Design Documents

- `ADR/storage/format-design.md` - Storage format for tasks (sharded directory structure, CRDT format)
- `ADR/testing/README.md` - Testing strategies catalog
- `packages/shared/src/utils/task-link-patterns.ts` - Current link format spec
- `packages/shared/src/utils/task-slug.ts` - Slug resolution system
- `website/features/tasks-projects.md` - Existing documentation for task links

## Understanding of the Tasks

There are 3 subtasks under NOTE-ag0. Here's my understanding and questions for each:

---

### NOTE-p67 (Bug): Task links should be `[[T:id]]` not `[[T:Project-shortid]]`

**Current behavior:** Task links are stored as `[[T:PROJECT-partialId]]` (e.g., `[[T:myproj-abc]]`). The link encodes the project slug prefix and a partial task ID.

**Requested change:** Task links should use `[[T:id]]` — just the raw task ID without the project prefix.

**Additional requirement:** Links should include a title so that if the linked item is deleted, we still know what it referenced.

#### Questions:

1. **New format**: Should the new format be `[[T:fullTaskId]]` (just the full 26-char Base32 ID, no project prefix)? Or `[[T:fullTaskId|Title Text]]`?
   - A title-bearing format like `[[T:abc123...|Fix login bug]]` would satisfy the "title for deleted items" requirement
   - This is a significant format change that affects parsing, rendering, autocomplete insertion, and text extraction

`[[T:fullTaskId|Title Text]]`

2. **Migration**: There are existing task links in notes using the old `[[T:PROJECT-partialId]]` format. Should we:
   - (a) Migrate existing links to the new format (risky — modifies CRDT content)
   - (b) Support both old and new formats for reading, but write new format going forward
   - (c) Something else?

Don't wokrry about backward compatibility

3. **Note links too?** The description says "links to notes and tasks should include a title." Currently note links are `[[noteId]]`. Should note links also get a title embedded? E.g., `[[noteId|Note Title]]`? Or is this task-links-only for now?

Yes

4. **Slug display**: Even though stored as `[[T:fullId]]`, the rendered chip should still show the human-readable slug (`PROJECT-abc`), right? The ID is just for storage/resolution stability.

That's correct.

---

### NOTE-7xk: Task Links & Ability to move a task to a different project

**Understanding:** Two related features:

- (a) Fix task link format (overlaps with NOTE-p67)
- (b) Add ability to move a task to a different project

#### Questions:

5. **Move task between projects — scope**: Is this desktop-only for now, or iOS too?

both

6. **State mapping when moving**: Projects have different state configurations. When moving a task to a project with different states:
   - Should we prompt the user to pick a new state?
   - Or map by name (e.g., "Doing" → "Doing" if it exists)?
   - What about task types — same question?

Map by name when it works, if not, prompt. Same for types

7. **Subtasks**: If a task has children, should moving it also move all subtasks? Or should subtasks stay in the original project?

subtasks stay in original project

8. **Autocomplete on slug**: The description says "autocomplete should autocomplete on the slug." Currently autocomplete triggers on `[[T:` and searches task titles. Should autocomplete also match on the slug text (e.g., typing `NOTE-p67` matches)? Or does this refer to the slug being what gets inserted?

autocomplete should _also_ match on the slug text

9. **Backspace behavior**: "Backspacing over the end of the slug shouldn't show the underlying text, but eat the whole `[[blahblah]]` bit." This means the task link chip should behave atomically — backspace deletes the entire link, not individual characters of the underlying `[[T:...]]` text. Is this the correct interpretation?

Correct

---

### NOTE-tcs (Feature): Ability to link to tasks from editors (iOS)

**Understanding:** Bring task link support to the iOS TipTap editor (which runs in a WKWebView). The editor already uses the same TipTap bundle as desktop.

#### Questions:

10. **iOS editor bundle**: The iOS editor uses `ios-editor-bundle.js`. Does this already include the TaskLink TipTap extension, or does it need to be added to the iOS build? If it's already included but just not wired up, that changes the scope significantly.

It might need to be added. There's a minute possibility that task links already even work.

11. **iOS bridge operations needed**: The iOS JavaScript bridge currently has no task lookup/search operations. We'll need to add:
    - `task.getBySlug(projectSlugPrefix, partialId)` — for resolving links
    - `task.search(query)` — for autocomplete
    - Task update subscriptions — for live color updates
      Is this the right scope, or should we keep it simpler (e.g., no autocomplete, just rendering)?

That makes sense

12. **Live state color updates on iOS**: The description says "presentation should show the color of the task (by state) and update live." On desktop this works via IPC subscriptions. On iOS, the bridge would need a mechanism to push updates to the WebView. How should this work — polling, or a push from Swift into JS?

## give me pros cons of each. There are other things we do that live update. This should probably work the same way.

## Ordering & Dependencies

13. **Suggested order**: I believe the natural order is:
    1. NOTE-p67 first (fix the link format — foundational change)
    2. NOTE-7xk second (move task + autocomplete improvements, builds on new format)
    3. NOTE-tcs last (iOS support, builds on the finalized format and desktop patterns)

    Does this ordering make sense to you?

## yes

## Verification Strategy

Based on the feature characteristics:

| Feature Aspect                                               | Applicable Strategies                                       |
| ------------------------------------------------------------ | ----------------------------------------------------------- |
| Task link format change (shared utils)                       | **Unit tests** — parsing, formatting, migration             |
| Desktop editor behavior (autocomplete, backspace, rendering) | **E2E Playwright** — existing `task-links.spec.ts` extended |
| Move task between projects                                   | **Unit tests** for logic, **E2E Playwright** for UI         |
| iOS task links                                               | **iOS testing** (XCTest) for bridge operations              |
| Sync of new format links                                     | **Multi-instance** tests if links sync between instances    |

Manual verification should only be needed for:

- Visual review of iOS task link chip styling (hard to automate visual appearance on iOS)

---

## Website Documentation

Task links are already documented in `website/features/tasks-projects.md`. Changes needed:

- Update link format documentation (if format changes)
- Add iOS task link support documentation
- Document "move task to project" feature

**Question:** Should "move task to a different project" be added to the website feature list? It seems like a significant enough capability to document.
