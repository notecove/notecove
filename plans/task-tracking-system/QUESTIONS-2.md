# Questions - Round 2: Follow-ups

## Slug Delimiter Character

### Q1: Alternative to `|`

You correctly note that `|` is a shell metacharacter. Here are options that meet your criteria:

**Requirements:**

- Not in base64url alphabet (`A-Za-z0-9-_`)
- Not a shell metacharacter
- Double-click in terminal stops before it

**Options:**

| Char | Shell-safe? | Double-click stops? | Notes                                       |
| ---- | ----------- | ------------------- | ------------------------------------------- |
| `.`  | Yes         | Yes (usually)       | Might confuse with file extensions          |
| `:`  | Yes         | Yes                 | Common in identifiers (e.g., Docker images) |
| `~`  | Mostly\*    | Yes                 | \*Special only at word start for home dir   |
| `@`  | Yes         | Yes                 | Used in npm scopes, git refs                |
| `#`  | No          | -                   | Comment character                           |
| `+`  | Yes         | Maybe               | Could work                                  |

**My recommendation**: `:` or `@`

- `PROJ-abc:defghijk` - colon is familiar from Docker image tags
- `PROJ-abc@defghijk` - @ is familiar from npm/git

Which do you prefer, or is there another character you have in mind?

`:` I think works best

## Project Storage

### Q2: Where Do Projects Live?

You said projects are first-class entities (A), but where should project definitions be stored?

Options:

- A) In the SD: `{SD}/projects/{projectId}/` with metadata
- B) In the SD root: `{SD}/projects.json` or similar
- C) Per-profile in the database (not synced via SD)
- D) As a special type of folder
- E) Something else?

Consider: Should projects sync across instances (like notes do)?

A, and yes it should definitely sync across instances. At some point, I'm considering a headless notecove, that's enough for the CLI to connect to so it can manage the replication to the storage directory. But probably not a project to add to this one.

Thinking it should probably use CRDT stuff for what we store there. It will probably contain things like view configurations and such.

### Q3: Project Slug Prefix Rules

What rules should govern the project slug prefix (the `PROJ` part)?

- Uppercase only? Mixed case?
- Max length? (JIRA uses 10 chars max)
- Allowed characters? (alphanumeric only? underscores?)
- Can it contain hyphens? (would conflict with the slug format `PROJ-abc`)

case insenstive, always displayed lower case. Max len of 10 is probably right.
Cannot contain hyphens as that's the delimiter between that and the id

## Task States & Auto-Completion

### Q4: Auto-Completion Direction

You said "completing all children completes the parent." Clarifying:

- Does this mean when the LAST child is marked DONE/WONT_DO, the parent auto-transitions to DONE?
  yes
- What if some children are DONE and some are WONT_DO?
  That counts as "DONE" for the purpose of tagging the parent DONE

- Does this cascade upward (grandparent auto-completes when all grandchildren done)?
  YES

### Q5: Parent State Constraints

Can a parent task be in IN_PROGRESS if all children are in TRIAGE? Or should there be state constraints based on child states?

Right now no constraints here.

## Kanban

### Q6: Kanban Columns

For the Kanban display, what are the columns?

- A) The task states (TRIAGE, SCHEDULED, IN_PROGRESS, VALIDATING, DONE, WONT_DO)
- B) User-configurable columns
- C) Something else?

B

### Q7: Kanban Scope

Is Kanban per-project, per-folder, or can it be across projects?

Per project I'm thinking

## Virtual Folders & Sortable Views

### Q8: Scope for This Feature

You mentioned:

- Sortable/filterable folder views (for notes too)
- Virtual folders (saved search/filter/sort views)

Are these:

- A) Part of the task tracking feature (this implementation)
- B) Prerequisite features to implement first
- C) Future features to defer

If (A) or (B), this significantly expands scope. Please confirm.

I'm thinking B

## Task Comments

### Q9: Comment Implementation

You mentioned comments should be like Jira (discussion below the task body) rather than the current note comments. The current system has:

- `comment_threads` - positioned comments on specific content
- `comment_replies` - threaded replies
- `comment_reactions` - emoji reactions

For tasks, do you want:

- A) A single linear discussion thread (no positioning, no threading)
- B) A single discussion with nested replies (like Jira)
- C) Reuse existing comment system but default to "document-level" rather than positioned
- D) Something else?

What do you recommend here. I'm torn.

## CLI Commands

### Q10: CLI Command Structure

What should the CLI be called and how should commands be structured?

Examples:

```bash
# Option A: notecove-tasks subcommand
notecove-tasks create "Fix the bug"
notecove-tasks list --status=IN_PROGRESS
notecove-tasks ready

# Option B: Standalone task CLI
nctask create "Fix the bug"
nctask list --status=IN_PROGRESS
nctask ready

# Option C: General notecove CLI with task subcommand
notecove task create "Fix the bug"
notecove task list --status=IN_PROGRESS
notecove task ready
```

Preference?

C

I'd like to have the ability to manipulate documents and folders as well from the CLI. I'm thinking that the plan documents and other documents that don't necessarily belong in the source tree could be managed here. For this we'd want to have the notecove app have a configuration for what folders can the CLI access, so it doesn't just scribble anywhere.

### Q11: `ready` Command Details

You mentioned a `ready` command. What criteria make a task "ready"?

- Status is SCHEDULED (not TRIAGE, not already IN_PROGRESS)?
- No unfinished blocking tasks?
- Something else?

Tasks that are not in a terminal state (DONE, WONT_DO) and do not have uncompleted blocking tasks. I think I worded that last one correctly, multiple negatives hurt my brain.

## Colors

### Q12: Color Implementation

You want to "color tasks pretty arbitrarily" for Kanban. Should this be:

- A) Free-form color picker (any hex/rgb value)
- B) Predefined palette (like Trello labels)
- C) Both (palette with custom option)

B

And is the color:

- A) A single background color for the task card
- B) Multiple tags/labels each with colors
- C) Something else?

A
