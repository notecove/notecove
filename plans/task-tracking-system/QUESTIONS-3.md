# Questions - Round 3: Scope Clarification & Final Details

## Comments Recommendation

### Q1: My Recommendation on Comments

You asked what I recommend. Here's my analysis:

**Option C (Reuse existing system, default to document-level)** is my recommendation because:

1. **Leverage existing infrastructure**: The comment system is already built with CRDT sync, reactions, and replies
2. **Consistency**: Same comment UX for notes and tasks reduces cognitive load
3. **Flexibility**: Users CAN still position comments on specific text if they want (useful for "this line is wrong")
4. **Less code**: We just need to default the anchor position to "document root" for new task comments

The main change would be:

- Task view shows comments in a dedicated section below the description (like Jira)
- When creating a comment on a task, it defaults to document-level rather than requiring text selection
- Existing threading and reactions work as-is

**Option B (nested replies like Jira)** would require:

- New data model (the current one is flat threads with replies)
- New UI components
- More implementation work

Do you accept my recommendation (C), or would you prefer something different?

Let's go with C

## Scope Clarification

### Q2: Virtual Folders as Prerequisite

You said virtual folders/sortable views should be "B - Prerequisite features to implement first."

This is a significant feature in its own right. To clarify:

**Option 1: Sequential implementation**

- First: Implement virtual folders & sortable views (for notes)
- Then: Implement task tracking (which uses virtual folders)
- Result: Two separate feature branches, significantly longer timeline

**Option 2: Minimal viable tasks first**

- First: Implement core task tracking (without advanced filtering)
- Basic views: "All tasks", "By project", "By status", "By folder"
- Then: Implement virtual folders as enhancement (applies to both notes and tasks)
- Result: Faster to a working task system

**Option 3: Interleaved**

- Build just enough virtual folder infrastructure for tasks
- Expand later to notes
- Risk: May need refactoring later

Which approach do you prefer? I want to make sure we're aligned on ordering since this affects the plan structure.

option 2 -- lets get tasks first

### Q3: CLI Document/Folder Access

You mentioned the CLI should be able to manipulate documents and folders, with access control (so it doesn't "scribble anywhere").

For this feature, should I:

- A) Include full document/folder CLI support now
- B) Include just task CLI now, add document/folder support later
- C) Include read-only document access now (for context), full write access later

My recommendation: B - Focus on tasks for this feature, add document/folder manipulation as a follow-up. The task system is already substantial.
B, but A later, but still in the plan

Yes this plan will be big, that's ok. I want a lot :)

## Kanban Details

### Q4: User-Configurable Columns

You said Kanban columns are user-configurable. What can users configure?

- A) Which task states appear as columns (hide/show certain states)
- B) Completely custom columns unrelated to state (like Trello lists)
- C) Both state-based columns AND custom columns

If B or C: What determines which tasks appear in which column? A filter/query per column?

C - It will be determined by board. If you have a board that uses states, then it just goes by states and moving a card changes the state of the task. Otherwise it's B and they can do whatever they want.

### Q5: Kanban as Default View?

Is Kanban the primary way to view tasks in a project, or just one of several views (list, Kanban, calendar, etc.)?

Kanban and folder views. I'm thinking a task card should look different than a regular note card though in the folder list.

At some point probably calendar view, but I don't have a clue what I want there at all, so that's just a "not this plan" thing.

## Color Palette

### Q6: Predefined Palette

For the predefined color palette, do you have specific colors in mind, or should I design a reasonable set (e.g., 8-12 colors similar to Trello)?

reasonable set will be fine

## CLI Access Control

### Q7: Access Token Flow

You mentioned "something in the notecove app itself" for allowing CLI access. What's the user flow?

My understanding:

1. User runs `notecove init` in a project directory (creates `.notecove` config)
2. Notecove app prompts "CLI at /path/to/project wants access. Allow?"
3. On approval, a shared secret is generated and stored in both places
4. CLI uses secret for all subsequent requests

Is this roughly what you have in mind, or something different?

That's even better than what I thought. The CLI would have way to list available profiles, and then specify the profile and the project in the init command, and the project should be displayed in the prompt (the profile need not be because that's how it found the instance in the first place)

### Q8: Folder Access Configuration

For the folder access control ("so CLI doesn't scribble anywhere"), where does this config live?

- A) In the Notecove app settings (per-CLI-project allowed folders)
- B) In the `.notecove` file (CLI specifies which folders it can access)
- C) Something else

And what's the granularity?

- Per-folder allowlist?
- Pattern-based (e.g., `plans/*`)?
- Read-only vs read-write per folder?

A

per folder allow list, but allowing an acces to a folder allows access to its subfolders.
I think right now, access means read and write, though we may want more later I guess.

## Task Creation Defaults

### Q9: Default Project

When creating a task, does it require a project, or can tasks be "projectless"?

If project is required: What happens when creating a task from the CLI in a directory without a `.notecove` file?

Yes projects are required. If creating a task without the .notecove file, then they'll have to supply the necessary as command line arguments, and the prompt in app should contain the full command line.

### Q10: Default Folder

Should tasks live in folders (like notes do), or are they only organized by project?

If tasks can be in folders: Is this independent of project, or does each project have its own folder tree?

Tasks can live in folders. And they can be independent of project. Though by default they live in their own folder tree. Implies: each project has a default folder, and that folder can't be deleted if it's still the default folder for a project.

Projects can be deleted. I'll take suggestions as to what that actually means.
