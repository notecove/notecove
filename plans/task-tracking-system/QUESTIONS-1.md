# Questions - Round 1: Task Tracking System

## Storage Architecture

### Q1: Task Storage Location

You mention "maybe there should be a tasks subfolder of the SD". I see two approaches:

**Option A: Tasks in `{SD}/tasks/` (separate from notes)**

- Pros:
  - Clear separation of concerns
  - Can have different sync frequencies (tasks might need faster sync)
  - Easier to manage different retention policies
  - Cleaner if tasks have substantially different structure
  - Can disable task sync without affecting notes
- Cons:
  - Separate activity logs to monitor
  - More complex replication coordination
  - If task descriptions ARE notes (as you spec), creates awkward split

**Option B: Tasks as a note type in `{SD}/notes/`**

- Pros:
  - Unified replication/activity logging (already built)
  - Task descriptions using note content is natural fit
  - Single codebase path for CRDT operations
  - Easier inter-linking between notes and tasks
- Cons:
  - Need to filter tasks vs notes in many places
  - Metadata gets more complex
  - Could clutter note listing

**My recommendation**: Option B with a discriminator field in metadata. The description-is-a-note requirement strongly suggests they should share infrastructure. What's your preference?

B

### Q2: Activity Logging Scope

If tasks are separate from notes, do they:

- A) Share the same activity logs (simpler, unified sync)
- B) Have separate activity logs (can tune sync behavior independently)
- C) Depends on answer to Q1?

## Project Concept

### Q3: What IS a Project?

You mention `SOMEPROJ-{uuid}` slugs, but what is a Project?

- A) A first-class entity stored somewhere (like an SD or folder)
- B) Just a string label attached to tasks
- C) Maps to an existing concept (e.g., an SD is a project, or a folder is a project)
- D) Something else?

If it's a first-class entity, where should project definitions live?

A

### Q4: Project Naming

For JIRA-style slugs like `SOMEPROJ-abc123`:

- What rules govern `SOMEPROJ`? (e.g., uppercase only, max length, allowed chars)
- Can projects be renamed? If so, do slugs change or stay historical?
- Is the project part of the slug purely cosmetic or semantically important?

Theres the project name, and the slug prefix. The slug must never change, but the project name can.

The project part of the slug can be used for filtering, as people will definitely want per-project views of things

## Slug System

### Q5: UUID Condensation

You mention "22-char condensed UUID". I assume this means base64url encoding of 16 bytes (128 bits) = 22 chars. Confirming that's the intent?

Standard UUID: `550e8400-e29b-41d4-a716-446655440000` (36 chars)
Base64url: `VQ6EAOKbQdSnFkRmVUQAAA` (22 chars)

It's whatever we're using for note uuids, which I believe is urlsafe base64

### Q6: Slug Uniqueness Buffer

You mention "2 or 3 additional chars of the compressed uuid just to ensure some longer longevity". To clarify:

- Does this mean the displayed unique prefix is ALWAYS at least 2-3 chars?
- Or does it mean we show `min(unique_prefix + 2, 22)` chars?
- Example: If `a` is unique, do we show `PROJ-abc|...` (3 chars) or `PROJ-a|bc...` (1 char)?

I' still debating about the additional chars. 1 is probably enough for now. Actually, lets just do a minimum of 3 chars. That gets to around 262,144 tasks (because that many randomly generated, the number where it's unique is somewhat less than that) before more is needed and that should have reasonable ergonomics for humans.

### Q7: Slug Display Format

The format `SOMEPROJ-{UNIQUE_PREFIX}|{REST OF UUID}` - is the `|` literal? So a display might look like:

```
PROJ-abc|defghijklmnopqrs
      ^unique part       ^can be omitted when typing
```

yes literal, as a double click for copy in a terminalwill stop at the `|`. In places where we accept slugs, they should accept it with the vertical bar.

Actually, using `|` in a shell will mean we need quoting. What's a better character that could work for something like this. We'd want

- not in the compressed uuid alphabet
- not a shell special character
- ideally double click copy in a terminal will stop before it

## Attachments

### Q8: New Attachment Types

You list PDFs, images, video, links, notes, and other tasks. Currently only images are supported.

For initial scope, should I:

- A) Only implement the task system, leaving new attachments for later
- B) Implement all attachment types as part of this feature
- C) Implement some subset (which ones?)

The prompt says "the extra attachment types should be considered for enabling for notes" - does this mean task attachments automatically become available for notes too?

If we break the implementation into phases, we'd start with A, and attachments would be a later phase.

As to enabling for notes, my thinking is: if we're adding this to tasks, we should add them to notes also. Again later in the phase.

### Q9: Link Attachments

"Links" as attachments - is this different from inline links in the note/task content? I.e., are we talking about:

- A) A separate metadata field for attached URLs
- B) Just using existing TipTap link support in the description

B

### Q10: Note/Task Attachments

When you attach a note to a task (or vice versa), is this:

- A) A reference/link (like inter-note links we have now)
- B) A copy/embedding
- C) Something else?

A is what I have in mind

## Task Relationships

### Q11: Parent Task Semantics

When a task has a parent:

- Is this purely organizational (folder-like hierarchy)?
- Does completing a parent affect children?
- Can tasks have multiple parents?

Tasks can have only one parent, so strictly a tree
completing all children completes the parent.

something I totally left off the fields of a task is the state. I'd want:

- TRIAGE
- SCHEDULED
- IN_PROGRESS
- VALIDATING
- DONE
- WONT_DO

I might decide to change the list, and even make it configurable later, possibly on a per project basis.

### Q12: "Discovered From" vs "Blocks"

These seem like different relationship types:

- **discovered from**: "While working on task X, I found I need to do Y"
- **blocks**: "Task X cannot proceed until task Y is done"

Are these just labels on the same underlying relationship type, or do they have different semantics/behaviors?

You've got the semantics of what they mean, but as far as datamodelling, it's just a list of other tasks as the value.

### Q13: Circular References

Can blocking relationships be circular? (A blocks B, B blocks A) Should we validate/prevent this?

We can't absolutely prevent it (because CRDT, parallelism), but we should prevent it when we can, and surface it when the task is displayed.

There's a cli command that I want called "ready" which shows things that are ready to be done, and it should notice if there's a circular item.

## CLI Architecture

### Q14: Instance Registry Location

You mention "file in an appropriate place" for notecove instances to register. On macOS this would be `~/Library/Application Support/Notecove/`. Should this be:

- A) A single file listing all instances
- B) A directory with one file per instance
- C) A SQLite database

B sounds best. Ideally there should be a process id or something, so we can know which ones are dead if a notecove instance fails to clean itself up. In there should be the instance id, profile id, and profile name, at least, so we can show the user human readable things.

### Q15: .notecove Configuration

The `.notecove` file/folder in project directories - what should it contain?

- Profile ID to connect to?
- Instance ID?
- Project name (for slugs)?
- Default filters/views?

That sounds about right

### Q16: CLI Authentication

You mention "access control" so CLI instance X can't talk to notecove instances other than permissioned ones. How should this work?

- A) Shared secret in `.notecove` file
- B) Per-instance API tokens
- C) Unix socket permissions (file system based)
- D) Something else?

Something in the notecove app itself, not the cli for allowing the access, and then a shared secret in the .notecove file probably. Unix socket perms probably won't do it because the user in this case is the same unix account. This is mostly to ensure that if human loses track of bookkeeping for some reason, notecove won't stomp around in the wrong place.

### Q17: CLI Scope

What operations should the CLI support initially?

- Create/read/update/delete tasks?
- List/search/filter tasks?
- Change task status?
- Add comments/attachments?
- All of the above?

all of the above

## UI/UX

### Q18: Priority Values

What are the valid priority values? Examples:

- A) Numbers (1-5, or unbounded)
- B) Named levels (low, medium, high, critical)
- C) Something else?

Let's go with 1-5.

### Q19: "Stickers" and "Colors"

The prompt ends with "CLI", "stickers", "colors" - are these features for this iteration or future notes?

Oh right. I'd like to be able to have a kanban display akin to trello, and I'd want to be able to color tasks pretty arbitrarily.

as for stickers, let's leave them out for now. I don't entirely know what I want there yet

## Platform Scope

### Q20: Which Platforms?

Should tasks be available on:

- A) Desktop only (initial scope)
- B) Desktop + iOS
- C) Desktop + iOS + CLI

The CLI seems core to the requirement. What about iOS?

I want all three. Obviously there's probably no way to connect to iOS from a CLI
, but the views and displays are meaningful there.

## Website Documentation

### Q21: Feature Documentation

This is a significant new feature. Should it be added to the website's feature documentation? If so:

- Which platforms should it list support for?
- Should it be a new top-level feature page or part of an existing page?

Platforms: desktop and ios
It should be a new top-level feature page.

Something this really wants for is sortable/filterable folder views. I want that anyway for notes, but if we have tasks in folders (no reason I think we can't), we'll want that sort of thing

Another feature along this is Virtual folders. Virtual folders are just a search/filter/sort view of all notes (where filter would contain things like

- type (note, task)
- folder it lives in and direct folder, or folder and descendants, or if it doesn't live in a folder at all
- - the attributes of tasks
    There are probably more things there to think of, but that's what I've got right now.

As for comments on tasks, I think rather than the way comments on notes work, this would be more like a discussion below the task content body. Like what Jira does. but I'm open to ideas here.
