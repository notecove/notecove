# Questions - Round 1

## CLI Configuration

1. **`.notecove` init**: The skill will need a `.notecove` config file to talk to the running app. Should the skill assume `notecove init` has already been run, or should it check and guide the user through setup if missing? My suggestion: assume it's done, fail early with a helpful message if not.

assume it's done, if not, remediate

2. **Project slug**: You mention a "CLAUDE project". What's the slug prefix for this project? Is it `CLAUDE`? Should the skill assume it exists, or create it if missing?

CLAUDE is the slug, and skill should assume it exists

## Folder Structure

3. **"Planning" top-level folder**: You say to assume the `Planning` top-level folder exists. The CLI needs a folder ID to create subfolders. Should the skill run `notecove folder list --json` to discover the Planning folder's ID by name, then use that as the parent for the `Claude/{slug}` subfolder? Or is there a more direct approach you prefer?

running `notecove folder list --json` is fine

4. **Folder nesting**: Is the structure `Planning/Claude/{slug}` (3 levels) or `Claude/{slug}` under Planning (2 levels, where "Claude" is a direct child of Planning)? i.e., does the "Claude" folder already exist, or should the skill also create that if missing?

Ah, sorry for the confusion, I meant `Claude/{slug}` (2 levels)

## Task Linking in Notes

5. **Task link format**: The editor uses `[[T:taskId|Title Text]]` syntax for task links (using the internal Base32 ID, not the human-readable slug like `CLAUDE-1`). When creating the PLAN note with links to tasks, I'd use this format. However, this means:
   - The skill must first create the tasks via `notecove task create`
   - Parse out the task ID from the output (or use `--json` on task create... which doesn't exist yet — task create doesn't have `--json` output)
   - Then compose the PLAN note content with `[[T:taskId|Step title]]` links

Seems like the CLI could output the necessary here when creating the task

**Problem**: `task create` doesn't have a `--json` flag. The slug is printed as `Slug: CLAUDE-1` in the console output. I could parse that, or I could add `--json` to `task create` first. Which do you prefer?

add --json for consistency

6. **Alternative**: Should the PLAN note just reference tasks by their slug (like `CLAUDE-42`) as plain text, rather than using the `[[T:...]]` internal link format? The internal links give you clickable navigation and the grey→green visual, but require the task ID. Plain slug text is simpler but less interactive.

I want the internal links

## Scope of Changes

7. **Files → Notes mapping**: Currently the skill creates these files:
   - `PROMPT.md` → Note titled "Prompt" in `Claude/{slug}/`
   - `QUESTIONS-{N}.md` → Note titled "Questions {N}" in `Claude/{slug}/`
   - `PLAN.md` → Note titled "Plan" in `Claude/{slug}/`
   - `VERIFICATION.md` → Note titled "Verification" in `Claude/{slug}/`
   - `PLAN-PHASE-{N}.md` → Note titled "Plan Phase {N}" in `Claude/{slug}/`
   - `QUESTIONS-PLAN-{N}.md` → Note titled "Plan Questions {N}" in `Claude/{slug}/`

   Is this mapping correct? Should ALL files become notes, or should some remain as git-tracked files?

Questions files should be named something like "Questions {N}: maybe some topic here"
PLAN-PHASE-{N} docs should be notes title "Plan Phase {N}: name of phase"

QUESTIONS-PLAN-{N}.md could be named "Plan Questions {N}: maybe a topic here"

Otherwise this looks good

8. **Git-tracked plans directory**: Should we still create `plans/{slug}/` in the repo at all? Or is the intent to move ALL planning artifacts into Notecove and eliminate the filesystem plans entirely?

The idea for now is to move all planning artifacts into Notecove

## Task State Mapping

9. **Task states**: The current plan uses emoji status (🟥 To Do, 🟨 In Progress, 🟩 Done). For Notecove tasks, should these map to the CLAUDE project's task states? What states does your CLAUDE project have? (I can look this up with `notecove project show CLAUDE` once CLI is configured.)

Todo, doing, deferred, done -- I'd rather you didn't defer, but I realize you're going to do it, so decided to make an affordance for it.

10. **Task granularity**: Currently the plan has top-level steps with sub-steps. Should each sub-step also be a task (as a child of the step's task), or only top-level steps?

each substep should be a task, where it's parent is the top level step task.

## Website Documentation

This is an internal tooling change (modifying a Claude Code skill definition). It doesn't add/remove/change any user-facing Notecove feature, so no website documentation updates are needed. Agreed?

agree

## Relevant Design Documents

- None directly applicable — this modifies `.claude/commands/feature.md`, which is a Claude Code skill definition, not Notecove application code
- However, the CLI source in `packages/cli/` is relevant for understanding available commands and their output formats

## Verification Strategy

This is a text file (skill definition) change. The verification is:

- **Manual**: Run the new `/feature` skill on a test task and verify it creates notes/tasks/folders correctly via the CLI
- **No automated tests**: Skill definitions are prompt templates, not executable code — there's nothing to unit test

The one exception: if we need to add `--json` to `task create`, that would warrant a test for the CLI command.

Also, as for tasks, I want a top level task named <Short description of feature> with the items under it being child tasks. And similar to that the main and sub tasks in the plan, main tasks should be a child of this top level task, and the subtasks children of the main tasks. If there are plan phases, those should be children of the top level task, and the main tasks in each phase should be subtasks of the phase task.
