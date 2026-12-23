---
title: 'Tasks & Project Management'
order: 8
---

NoteCove includes a powerful task management system with Kanban boards, custom workflows, and project organization.

## Tasks Beyond TODO Lists

Tasks are rich, first-class entities — not just checkboxes. They have descriptions, types, priorities, relationships, and custom workflows.

![Tasks as rich entities](/images/screenshots/tasks-not-just-todos.png)

## Tasks as First-Class Entities

Unlike many note-taking apps where tasks are just checkboxes in notes, NoteCove treats tasks as **independent entities** with their own storage, metadata, and capabilities.

### Key Differences from Notes

| Feature           | Notes                    | Tasks                                                        |
| ----------------- | ------------------------ | ------------------------------------------------------------ |
| **Metadata**      | Title, folder, pinned    | Title, folder, pinned, state, priority, type                 |
| **Organization**  | Folders only             | Folders, projects, states, types                             |
| **Views**         | List, search             | Kanban boards, filters, list, search                         |
| **Relationships** | Links to notes and tasks | Parent tasks, blockers, discovered, links to notes and tasks |

## Creating Tasks

### Quick Task Creation

1. Click the **New Task** button at the top of the notes list pane, or create from within a project window
2. **Enter title** and press Enter
3. **Task created** in the default project

### Task Properties

Each task has rich metadata:

**Basic Properties**:

- **Title**: Brief description of the task
- **Description**: Rich text content (same editor as notes)
- **Folder**: Organize tasks in folders (optional)

**Project Management**:

- **Project**: Which project this task belongs to
- **State**: Current status (e.g., Backlog, In Progress, Done)
- **Priority**: P0 (Critical) to P4 (Low)
- **Type**: Task category (e.g., Bug, Feature, Chore)
- **Assignee**: Who is responsible for the task

**Relationships**:

- **Parent Task**: Subtask relationships
- **Blockers**: Tasks blocking this one
- **Discovered From**: Source task that led to creating this one

## Projects and Workflows

### Creating and Managing Projects

Projects are managed directly from the **Projects** section in the left sidebar:

- **Create**: Click the `+` button in the Projects section header
- **Edit**: Click the three-dot menu (⋮) on any project and select "Edit" to configure its name, description, workflow states, and task types
- **Delete**: Click the three-dot menu and select "Delete" to archive a project (reversible)
- **Show Deleted**: Click the `...` overflow menu on the Projects heading to toggle visibility of archived projects
- **Restore/Purge**: Archived projects show "Restore" and "Purge Forever" options in their three-dot menu

### Custom Projects

Create projects with:

- **Unique Slug Prefix**: Short identifier for tasks (e.g., `PROJ`)
- **Custom States**: Define your workflow (e.g., Backlog → In Progress → Review → Done)
- **Custom Types**: Categorize tasks (e.g., Bug, Feature, Research, Chore)
- **Multiple Boards**: Different Kanban views for different purposes

### State Configuration

Each state can have:

- **Name**: Display name (e.g., "In Progress")
- **Color**: Visual indicator
- **Terminal Flag**: Is this a final state?
- **Order**: Position in workflow

### Type Configuration

Task types enable filtering and organization:

- **Name**: Type name (e.g., "Bug")
- **Color**: Visual indicator
- **Order**: Sort order in type list

### Project Archiving & Purging

Projects can be archived (soft-deleted) when no longer active, and purged when you want to permanently remove them.

**Archive** (reversible):

- Removes project from the active project list
- Tasks remain accessible if you enable "Show Deleted" from the Projects section overflow menu
- Project can be restored at any time
- On desktop, archiving a project automatically closes its window if open

**Purge** (irreversible):

- Only available on archived projects
- Permanently deletes **all tasks** in the project (records tombstones for cross-instance sync)
- Marks the project as purged in the CRDT (syncs to all instances)
- Hard-deletes the project from the local database, freeing the slug prefix for reuse
- Other instances detect the purge via CRDT sync and clean up their local data automatically
- A confirmation dialog shows the number of tasks that will be permanently deleted

**Platforms**: Desktop and iOS both support archive and purge.

## Project Windows

<!-- TODO: Add screenshot of project window in Kanban view showing split-pane layout -->

### Dedicated Windows for Projects

Each project can open in its own dedicated window, giving you a focused view of that project's tasks. This allows you to:

- **Work on multiple projects simultaneously**: Open several project windows side-by-side
- **Separate concerns**: Keep project work separate from note-taking in the main window
- **Maintain context**: Each window remembers its view mode, size, and position

### Opening Project Windows

**From the Projects Panel**:

1. Click on any project in the left sidebar
2. A new window opens showing that project's tasks
3. Clicking the same project again focuses the existing window

**Window Behavior**:

- One window per project maximum (clicking opens or focuses)
- Windows remember their size and position across app restarts
- Window title shows project name: "Project Name - NoteCove"

### View Modes

Project windows support two view modes that you can toggle between:

#### Kanban View

Board-style visualization with columns for each state:

- **Drag & Drop**: Move tasks between states by dragging cards
- **Visual Grouping**: See workflow stages at a glance
- **Board Positions**: Task order within columns is preserved
- **State Columns**: One column per project state

#### List View

<!-- TODO: Add screenshot of project window in List view showing task cards with metadata -->

Linear list of all tasks with enhanced details:

- **Two Sections**: Active tasks (top) and Completed tasks (bottom)
- **Rich Task Cards**: Show description preview, relationships, metadata
- **Manual Ordering**: Drag to reorder within each section
- **Description Preview**: First 2 lines of task description shown
- **Metadata Display**: State, priority, type, assignee, due date
- **Relationship Indicators**: Parent task, blockers, child count badges
- **Comment Count**: Number of comments on each task

**Toggle Between Views**:

- Click the view toggle button in the project window header
- View mode preference is saved per-project
- Persists across app restarts

### Window Management

**Window Cleanup**:

- Deleting a project automatically closes its window
- Removing a Storage Directory closes all project windows for that SD
- Deleting a selected task in a project window deselects it

### Task Detail Panel

Project windows use a split-pane layout:

- **Left Pane**: Kanban board or List view
- **Right Pane**: Task detail panel (when a task is selected)

Click any task to view and edit its details in the right pane:

- Full task editor with rich text description
- All task metadata (state, priority, type, etc.)
- Comments, relationships, and attachments
- A colored stripe down the left edge of the header (slug, title, dates) shows the task's current state at a glance. It updates live when the state changes, including changes made by the CLI or an agent, so you can tell when something has moved on without opening the State menu. iOS shows the same stripe in the task detail header, reflecting the state you set there.
- Close the detail panel to return to full-width board/list

With a task selected, `Cmd+P`/`Ctrl+P` opens a print preview for that task — see [Print](/docs/features/import-export#print).

### Task Search

Filter tasks within a project using the search box in the project window header:

**Search Features**:

- **Full-text search**: Matches task titles and descriptions
- **Slug search**: Type task slugs (e.g., "PROJ-123") to find specific tasks
- **Instant filtering**: Results update as you type (with 2+ characters)
- **Clear search**: Click the X button or press Escape to show all tasks again
- **Persists across views**: Search query remains when toggling between Kanban and List views

**Search Behavior**:

- Search is scoped to the current project
- Works in both Kanban and List view modes
- Selected task is automatically deselected if filtered out by search
- Shows "No matching tasks" when search returns no results

#### Ad Hoc Filters

Beyond plain text, the project window search box understands filter operators, and a **Filter tasks** button next to it opens a filter popover with the same criteria as custom board columns. Press `Cmd+Shift+F` (`Ctrl+Shift+F` on Windows/Linux) in a project window to jump to the search box.

| Operator                 | Example                               | Matches                                                                                 |
| ------------------------ | ------------------------------------- | --------------------------------------------------------------------------------------- |
| `state:`                 | `state:"in progress"`                 | Tasks in that state                                                                     |
| `type:`                  | `type:bug`, `type:none`               | Tasks of that type (or with no type)                                                    |
| `tag:`                   | `tag:urgent`                          | Tasks with that hashtag (repeat for all-of)                                             |
| `priority:`              | `priority:1`                          | Priority 1-5                                                                            |
| `blocked:`               | `blocked:open`                        | `none`, `completed` or `open` blockers                                                  |
| `depth:`                 | `depth:leaf`                          | `root`, `leaf`, `parent`, `has-parent`, and so on                                       |
| `under:`                 | `under:PROJ-12`                       | That task and everything beneath it                                                     |
| `created:` / `modified:` | `created:>=2026-01-01`, `modified:7d` | A date, a range using `>`, `>=`, `<`, `<=`, or a relative `Nd` (within the last N days) |

Everything else you type is searched as text. Operators that can't be resolved (for example an unknown state) are searched as text and flagged under the search box.

- **Subtree focus**: Pick a subtree in the popover, or right-click a task card and choose **Focus on subtree**. It shows as a chip under the header and works in both Kanban and List views.
- **Combined with columns**: Ad hoc filters are applied on top of each board column's own filter.
- **Session only**: Ad hoc filters are per project window and are not saved. Use **Clear filters** to reset them.

## Kanban Boards

Kanban boards are displayed in project windows, providing a visual workflow view.

### Board Types

Each project can have multiple custom boards with different filters and configurations.

### Custom Boards

Create multiple boards per project with different filters:

- **State Filters**: Show only specific states
- **Type Filters**: Show only specific types
- **Tag, Priority, Blocker and Depth Filters**: Narrow columns by hashtag, priority, blocker status or task depth. Tags are picked from a searchable set of chips, like the Tag Panel: click once to require a tag, twice to exclude it, a third time to clear it
- **Subtree Filter**: Show only one task and its descendants
- **Date Filters**: Created/modified date ranges, or relative "within the last N days" windows — the two kinds can be mixed in the same filter
- **Multiple Views**: Different boards for different purposes (e.g., "Current Sprint", "Backlog Review")

### Board Features

- **Drag & Drop**: Move tasks between state columns on the default state-based board
- **Visual Indicators**: Priority badges, task types, blocker warnings
- **Task Selection**: Click task to view details in right pane
- **Persistent Positions**: Task order within columns saved per board
- **Live Updates**: Boards sync in real-time across instances
- **Board Switching**: Dropdown in project window header to switch between boards
- **Duplicate Board**: From board settings, **Duplicate Board** duplicates the current board — same type and columns — as "Copy of {name}" and switches to it, leaving the original untouched. Also available from the CLI: `notecove project board duplicate <slug-prefix> <board-id>`.

> **Note:** Custom filter-based boards do not support drag-and-drop between columns. Only the default state-based board supports cross-column drag.

### Sorting Cards in a Column

Each column on a board (state-based or custom) can order its cards by up to two keys instead of by hand.

**Desktop:** open the board settings, select a column and use **Sort cards**: pick a key under **Sort by**, then optionally a second under **Then by**. **No sort** puts the column back to manual order.

**iOS:** tap **Board Settings**, tap a column, and use the **Sort** section with the same two pickers.

| Key           | Orders by                                                                            | Direction choices                         |
| ------------- | ------------------------------------------------------------------------------------ | ----------------------------------------- |
| Priority      | Task priority                                                                        | Highest first / Lowest first              |
| Created       | Creation date                                                                        | Oldest first / Newest first               |
| Last modified | Last modified date                                                                   | Oldest first / Newest first               |
| Type          | Position of the task's type in the project's type list                               | Type list order / Reverse type list order |
| Tag           | The smallest hashtag on the task that starts with a prefix you enter, such as `#pr-` | Smallest first / Largest first            |

- **Direction wording** changes with the key, so you never have to work out what "ascending" means for priority.
- **Tag prefix**: the leading `#` is optional. Choose how the rest is compared: **Number** (`#pr-83095`), **Natural** (`a2` before `a10`) or **Text**.
- **Missing values go last**: tasks with no priority, no matching tag and so on sort after the rest, whichever direction you choose.
- **No manual ordering** while a column is sorted: dragging within the column is switched off, and the column header shows a summary such as "Sorted by Priority (highest first), then Created (oldest first)".
- **Pinned tasks** still float to the top of a sorted column on desktop.
- **Sync**: the sort is part of the board, so it syncs between desktop, iOS and the CLI. Columns that existed before default to no sort.
- **CLI**: `notecove project board change ... --sort` sets a column's sort. See [Configure Project Boards from the CLI](/docs/howto/configure-boards-from-cli).

## Task Relationships

### Parent-Child Tasks

Break down large tasks:

1. Create a parent task: "Implement user authentication"
2. Create child tasks: "Design login UI", "Add password hashing", "Write tests"
3. Parent shows child count
4. Navigate between parent and children

### Blockers

Track dependencies:

- **Add Blocker**: Task A blocks Task B
- **Visual Indicators**: Tasks with blockers show warning badge
- **Ready View**: Shows tasks with no unblocked dependencies
- **Auto-Update**: Completing blocker updates blocked task

### Discovered From

Track task origins:

- **Working on Task A**: Discover need for Task B
- **Mark Task B as "Discovered From Task A"**
- **Trace Origins**: Understand why tasks were created
- **Context Preservation**: Link back to source discussions

### Backlinks for Tasks

See which notes reference each task — and which tasks reference each note.

![Backlinks for tasks](/images/screenshots/backlinks-for-tasks.png)

### Attachments for Tasks

Drag a file from Finder onto a task's description to attach it — images, PDFs, videos, and other files are all supported, the same as in a note.

- Click the attachments icon in the task detail header to open the **Attachments** side panel, listing every file attached to the task
- Open or export any attachment directly from the panel
- The Attachments and Backlinks panels share the same slot in the task detail pane — opening one closes the other

## Task Slugs

Each task gets a unique slug in the format `{PROJECT_PREFIX}-{NUMBER}`:

**Examples**:

- `NOTECOVE-123`: Task 123 in the NoteCove project
- `BLOG-5`: Task 5 in the Blog project

**Slug Features**:

- **Unique per project**: Numbers auto-increment
- **Quick search**: Type slug to find task instantly
- **Copy slug**: Share task references easily
- **Copy task link**: Use the link button next to the slug in the task header, or right-click a task and choose "Copy Task Link", to copy a `[[T:id|title]]` link you can paste into any note
- **Link from notes**: Reference tasks in note content (see [Task Links in Notes](#task-links-in-notes))

## Task Links in Notes

Reference tasks directly from your notes using the task link syntax. This creates clickable chips that show task information and stay up-to-date — live, so changes in the task are reflected instantly.

### Task Link Autocomplete

Type `@` in any note to see task, folder, and date suggestions with intelligent autocomplete.

![Task link autocomplete](/images/screenshots/task-link-autocomplete.png)

### Syntax

Use double brackets with the `T:` prefix followed by a task slug:

```
[[T:PROJECT-abc]]
```

**Examples**:

- `[[T:NOTECOVE-123]]` - Links to task 123 in the NoteCove project
- `[[T:BLOG-a5f]]` - Links to task with partial ID "a5f" in the Blog project

### Display

Task links render as inline chips showing:

- **Slug**: Short task identifier (e.g., `PROJ-abc`)
- **State**: Current status with color (e.g., `In Progress`)
- **Title**: Task title

### Autocomplete

Type `[[T:` to trigger autocomplete:

1. Type `[[T:` in the editor
2. Continue typing to search tasks by title or slug
3. Use arrow keys to navigate suggestions
4. Press Enter to insert the selected task link
5. Press Escape to cancel

### Automatic Ticket-Slug Linking

You don't need to type `[[T:` at all to link a task — just write its slug as plain text, the way you'd reference it anywhere else (in a commit message, a chat, a code comment):

```
Fixed by PROJ-42, see also BLOG-a5f
```

As soon as the slug uniquely identifies one task in a project you have access to, it's converted into a real task link automatically — no autocomplete needed. If the same slug prefix matches more than one task, a picker opens so you can choose which one you meant, the same picker used by `[[T:` autocomplete.

This keeps task references useful even after a task is deleted — the link carries the task's full id and title, so you still know what it pointed to — and means you (or an AI agent) never need to hand-construct a `[[T:id|title]]` link just to mention a task.

Automatic linking applies everywhere task links do: notes, task bodies, and comments, on both desktop and iOS. Content created by the [command-line interface](/docs/features/cli) is scanned and linked the same way.

### Preview Popup

Click any task link chip to see a preview popup with:

- Full task title and slug
- Current state, priority, and type
- Content preview
- Subtask count and blocker warnings
- "Open Task" button to navigate to the task

### Inline Unfurl (Desktop)

Right-click a task link chip and choose **Unfurl** to expand it in place into a card, right inside the note — no popup, no navigation away from what you're writing. The card shows the same fields as a task card on the board (state, slug, type, pinned status, title, tags, folder path, priority) plus the task's full body, rendered live and read-only. Right-click the card (or the chip) again and choose **Collapse** to fold it back into a chip.

- **Unfurl all / Collapse all**: right-click any task link or unfurled card and choose "Unfurl all task links" / "Collapse all task links" to expand or fold every task link in the note at once
- **Placement**: the card appears directly below the paragraph containing the link, or inside the enclosing list item if the link is in a list
- **Live**: both the card's header (state, title, tags, etc.) and its body update instantly as the linked task changes, including from edits made in another window
- **Deleted tasks**: unfurling a link to a deleted task shows a placeholder card with just a Collapse button
- **No nested unfurl**: task links that appear inside an unfurled card's body always render as plain chips, so unfurling can't cascade
- **Keyboard accessible**: reachable via the context menu's keyboard navigation, and the card's own Collapse/"Go to ticket" buttons work with Tab and Enter/Space

Unfurl state isn't saved — it's a per-session view preference, so a note always opens with every task link collapsed to a chip.

### Live Updates

Task link chips (and unfurled cards, see above) update automatically when:

- Task state changes (e.g., moved to "Done")
- Task title is edited
- Task is deleted (shows "deleted" indicator)

![Task links live update](/images/screenshots/task-links-live-update.gif)

### Keyboard Accessibility

- **Tab**: Focus task link chips
- **Enter/Space**: Open preview popup on focused chip
- **Escape**: Close preview popup

## Move Task Between Projects

Reassign a task to a different project when priorities shift or you realize it belongs elsewhere.

### How to Move

- **Desktop**: Right-click a task and select "Move to Project...", or use the move button in the task detail header
- **iOS**: Long-press a task card and select "Move to Project..."

### What Happens When You Move

- **State mapping**: NoteCove maps the task's current state to the destination project's workflow by name. If no matching state name exists, you'll be prompted to choose one.
- **Type mapping**: Same name-based mapping for task types, with a prompt if no match.
- **Subtasks stay**: Child tasks move with the parent automatically.
- **Slug changes**: The task gets a new slug in the destination project (e.g., `OLD-abc` becomes `NEW-def`).
- **Links update**: Existing task links continue to work since they reference the task by ID, not slug.

## Pinning Tasks

Pin important tasks to keep them at the top of any list. Pinning works across all task views: folder sidebar, project list, and Kanban boards.

### How to Pin

- **Context Menu**: Right-click a task and select "Pin" (or "Unpin" to remove)
- **Task Detail Panel**: Click the pin icon in the task detail header

### Pinned Task Behavior

- **Folder sidebar**: Pinned tasks float to the top of the task list
- **Project list view**: Pinned tasks appear first in both active and completed sections
- **Kanban boards**: Pinned tasks float to the top within each column
- **Cross-instance sync**: Pin state syncs across all devices via CRDT

## Duplicating Tasks

Right-click any task and select **Duplicate** to create an exact copy. The duplicate is placed as a sibling (same folder, project, and parent task).

### Title Behavior

- **Normal tasks**: The duplicate is titled `"Copy of <original title>"`. If the task already starts with "Copy of", no additional prefix is added.
- **Template tasks**: If the original title starts with `TEMPLATE: `, that prefix is stripped and the remainder becomes the new title — without any "Copy of" prefix. This lets you maintain a template task and spin off clean copies.

### What Is Copied

| Field           | Behavior                                   |
| --------------- | ------------------------------------------ |
| Title           | "Copy of …" (or template prefix stripped)  |
| State           | Copied from original                       |
| Priority        | Copied from original                       |
| Type            | Copied from original                       |
| Parent task     | Copied (sibling of original)               |
| Folder          | Copied (same folder)                       |
| Description     | Copied (full rich-text content)            |
| Pinned          | **Not copied** — duplicate starts unpinned |
| Blockers        | **Not copied** — cleared                   |
| Discovered-from | **Not copied** — cleared                   |

After duplication, NoteCove navigates to the new task automatically.

### Batch Duplicate

With multiple tasks selected (see [Task Multiselect](#task-multiselect-desktop)), right-click and choose **"Duplicate N tasks"** to duplicate all at once.

### Task Templates

The `TEMPLATE: ` prefix is a lightweight templating convention. Name a task `TEMPLATE: Sprint Planning` and duplicate it each sprint — the copy is called `Sprint Planning`, ready to use without any renaming.

## Task Multiselect (Desktop)

Select multiple tasks at once to perform batch operations.

### Selection Methods

- **Cmd/Ctrl+Click**: Toggle individual tasks into/out of the selection
- **Shift+Click**: Select a range of tasks (from the last clicked to the current)
- **Click without modifiers**: Deselects all and opens the clicked task

### Selection Indicators

- Selected tasks are highlighted with a blue tint
- A badge at the top of the task list shows "N tasks selected" with a "Clear Selection" button

### Batch Operations

Right-click on any selected task to see batch options:

- **Duplicate N tasks**: Create copies of all selected tasks (see [Duplicating Tasks](#duplicating-tasks))
- **Delete N tasks**: Permanently delete all selected tasks (with confirmation dialog)
- **Move N tasks to...**: Move all selected tasks to a different folder

### Multi-Drag

Drag any selected task to a folder in the sidebar to move all selected tasks at once. The drag preview shows "N tasks" to indicate a batch operation.

## Desktop-Specific Features

### Project Windows

The dedicated project window feature is desktop-only, providing:

- Multiple windows open simultaneously
- Native window management (minimize, maximize, full-screen)
- Keyboard shortcuts for cycling between project windows
- Persistent window positions across restarts

See the [Project Windows](#project-windows) section above for full details.

### Inline Task Link Unfurl

Expand a task link into a live, read-only card right inside a note, instead of opening a preview popup. See [Inline Unfurl](#inline-unfurl-desktop) above for full details.

## iOS Support

iOS includes full task management support:

- **Task List View**: Browse tasks per project with state filtering
- **Kanban Board View**: Visual board with columns per workflow state, drag-and-drop between columns
- **Task Detail View**: View and edit task properties (title, state, type, priority, color) with full rich-text editor
- **Rich Text Editor**: Full TipTap editor for task descriptions — same formatting capabilities as notes (headings, lists, code blocks, tables, etc.)
- **Photo Attachments**: Add photos to tasks directly from the camera roll, stored as co-located attachments
- **Comments & Discussion**: Full comment thread support — add comments, reply, resolve, and delete threads on tasks
- **Task Creation**: Create tasks within projects from the task list
- **Task Links in Notes**: Type `[[T:` in notes to autocomplete task references — renders as clickable chips showing slug, state, and title. Tap a task link to open the task detail view.
- **Move Tasks**: Move tasks between projects with state/type mapping
- **Column Sorting**: Sort each board column by up to two keys (priority, created, last modified, type, tag prefix); the column header shows the sort. See [Sorting Cards in a Column](#sorting-cards-in-a-column)
- **Board Configuration**: Edit board settings, add/remove columns, custom filter-based columns. Columns using criteria that are only editable on desktop (tags, depth, subtree, dates) must be edited on desktop. iOS does not yet apply the tag and depth criteria when filtering those columns
- **Context Menu**: Long-press task cards to move between states
- **Live Updates**: GRDB observation ensures the board updates in real-time as changes sync. Task link chips update automatically when task state or title changes.
- **Cross-Platform Sync**: Changes made on iOS replicate to desktop and vice versa via the activity log

## Best Practices

### Project Organization

- **One project per major effort**: Don't create too many projects
- **Clear state names**: Use workflow-specific terms your team understands
- **Consistent types**: Standardize task categorization across projects

### Task Hierarchy

- **Limit depth**: 2-3 levels max (parent → child → grandchild)
- **Right-size tasks**: Tasks should be completable in days, not months
- **Use types over hierarchy**: Prefer flat structures with good type classification

### Workflow Design

- **Keep it simple**: 3-5 states is usually enough
- **Terminal states**: Mark completion states as terminal
- **Consistent colors**: Use color coding systematically

## Related Features

- [Import & Export](/docs/features/import-export) - Export tasks with markdown export
- [Folders & Organization](/docs/features/folders-organization) - Organize tasks in folders
- [Search](/docs/features/search) - Full-text search across tasks
- [Offline Sync](/docs/features/offline-sync) - Task sync mechanism

## Technical Details

- [Offline Sync](/docs/features/offline-sync) - How sync and storage works
