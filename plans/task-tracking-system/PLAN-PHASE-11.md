# Phase 11: Website Documentation - Detailed Plan

**Status:** 🟥 To Do
**Parent:** [PLAN.md](./PLAN.md)
**Depends on:** All previous phases

---

## Overview

This phase creates documentation for all new features:

- Task tracking feature page
- Kanban board documentation
- CLI documentation
- Desktop and iOS feature list updates
- Screenshots for all major features

---

## 11.1: Task Tracking Feature Page

### 11.1.1: Create Feature Page

File: `website/features/task-tracking.md`

```markdown
---
title: Task Tracking
description: Comprehensive task management with JIRA-style slugs, Kanban boards, and CLI integration
---

# Task Tracking

Notecove's task tracking system brings powerful project management capabilities directly into your notes. Tasks are a special type of note that include project management metadata, making them fully editable with real-time collaboration while tracking state, priority, and relationships.

## Key Features

### JIRA-Style Slugs

Every task gets a unique, readable identifier like `myproj-abc:defghijk`. The slug system makes tasks easy to reference in conversations, commits, and other tools.

- **Short form**: `myproj-abc` - unique within your project
- **Full form**: `myproj-abc:defghijk` - globally unique
- Copy slugs with one click to reference tasks anywhere

### Projects

Organize tasks into projects, each with:

- A unique slug prefix (e.g., `myproj`)
- Customizable states (TODO, DOING, DONE, or create your own)
- Customizable task types (Bug, Feature, Chore, etc.)
- Default folder for new tasks
- State colors for visual distinction

### Task States

Define your workflow with custom states:

- Create any states you need
- Mark states as "terminal" (e.g., Done, Won't Do)
- Assign colors to each state
- Reorder states to match your workflow

### Task Relationships

Connect tasks to understand dependencies:

- **Parent/Child**: Break large tasks into subtasks
- **Blocks/Blocked by**: Track dependencies
- **Discovered from**: Link tasks to their origin
- Auto-completion: Parent tasks complete when all children finish

### Rich Task Details

Each task includes:

- Full TipTap editor for descriptions (same as notes!)
- Priority (1-5)
- Task type
- Color coding
- Comments with threads and reactions
- Created/modified timestamps

## Kanban Boards

Visualize your workflow with drag-and-drop Kanban boards.

### State-Based Boards

Automatically organized by task state:

- Columns match your project's states
- Drag tasks to change state
- Real-time updates across devices

### Custom Boards

Create filtered views for any purpose:

- Filter by priority, type, or custom criteria
- Save multiple boards per project
- Perfect for sprint planning or backlog grooming

![Kanban Board Screenshot](/screenshots/kanban-board.png)

## Task Cards

At a glance, see everything important:

- State indicator with color
- Priority bars
- Task type badge
- Child task count
- Blocked indicator (⚠️)
- Custom color stripe

![Task Card Screenshot](/screenshots/task-card.png)

## Integration with Notes

Tasks live alongside your notes:

- Tasks appear in folder views
- Filter to show notes, tasks, or both
- Sort by any field
- Full-text search across tasks
- Smart folders for saved filters

## Platforms

Task tracking works everywhere:

- **Desktop**: Full-featured task management
- **iOS**: Complete mobile experience
- **CLI**: Automation and LLM integration

## Getting Started

1. **Create a Project**: Go to Settings → Projects → New Project
2. **Set a Slug Prefix**: Choose a short, memorable prefix (e.g., `myproj`)
3. **Configure States**: Use defaults or customize your workflow
4. **Create Your First Task**: Click "New Task" in any folder

[Learn more about the CLI →](/features/cli)
```

- [ ] 🟥 Create task-tracking.md
- [ ] 🟥 Document key features
- [ ] 🟥 Add feature images placeholders
- [ ] 🟥 Link to CLI documentation
- [ ] 🟥 Update plan docs

### 11.1.2: Add Screenshots

Create screenshots for:

```
website/public/screenshots/
  kanban-board.png
  task-card.png
  task-detail.png
  project-settings.png
  task-relationships.png
```

- [ ] 🟥 Create Kanban board screenshot
- [ ] 🟥 Create task card screenshot
- [ ] 🟥 Create task detail screenshot
- [ ] 🟥 Create project settings screenshot
- [ ] 🟥 Create relationships screenshot
- [ ] 🟥 Update plan docs

### 11.1.3: Add to Navigation

File: `website/.vitepress/config.ts`

```typescript
// Add to sidebar
{
  text: 'Features',
  items: [
    { text: 'Notes', link: '/features/notes' },
    { text: 'Task Tracking', link: '/features/task-tracking' },  // Add this
    { text: 'Kanban Boards', link: '/features/kanban' },         // Add this
    { text: 'CLI', link: '/features/cli' },                       // Add this
    // ... other features
  ]
}
```

- [ ] 🟥 Add task tracking to sidebar
- [ ] 🟥 Add Kanban to sidebar
- [ ] 🟥 Add CLI to sidebar
- [ ] 🟥 Update plan docs

---

## 11.2: Feature List Updates

### 11.2.1: Update Desktop Features

File: `website/features/desktop.md`

Add task tracking to the feature list:

```markdown
## Task Management

- **Projects**: Organize tasks with JIRA-style slugs
- **Kanban Boards**: Visual workflow management with drag-and-drop
- **Task States**: Customizable workflow states with colors
- **Task Relationships**: Parent/child, blocking, and discovery links
- **Auto-completion**: Parent tasks complete when children finish
- **Priority System**: 1-5 priority levels for task ordering
- **Smart Folders**: Saved filters for quick access to task views
```

- [ ] 🟥 Add task management section
- [ ] 🟥 Add Kanban features
- [ ] 🟥 Add project features
- [ ] 🟥 Update plan docs

### 11.2.2: Update iOS Features

File: `website/features/ios.md`

Add task tracking to iOS features:

```markdown
## Task Management

- **Full Task Support**: Same task features as desktop
- **Kanban Boards**: Swipe and drag to manage tasks
- **Quick Task Creation**: Create tasks from anywhere
- **Task Notifications**: Stay updated on task changes
- **Offline Support**: Manage tasks without connection
```

- [ ] 🟥 Add task management to iOS features
- [ ] 🟥 Add iOS-specific screenshots
- [ ] 🟥 Update plan docs

### 11.2.3: Update Landing Page

File: `website/index.md`

Add task tracking to the hero features:

```markdown
## Features

### Notes with Real-Time Collaboration

Take notes anywhere, sync everywhere.

### Task Tracking with Kanban <!-- Add this -->

Manage projects with JIRA-style tasks and visual Kanban boards.

### CLI for Automation <!-- Add this -->

Integrate with Claude Code and other tools.
```

- [ ] 🟥 Add task tracking to hero
- [ ] 🟥 Add CLI to hero
- [ ] 🟥 Update screenshots
- [ ] 🟥 Update plan docs

---

## 11.3: CLI Documentation

### 11.3.1: Create CLI Feature Page

File: `website/features/cli.md`

````markdown
---
title: Command Line Interface
description: Integrate Notecove with your development workflow
---

# Command Line Interface

The Notecove CLI enables integration with development tools, automation scripts, and AI assistants like Claude Code.

## Installation

The CLI is included with Notecove Desktop. Add it to your PATH:

```bash
# macOS
export PATH="$PATH:/Applications/Notecove.app/Contents/Resources/bin"

# Linux
export PATH="$PATH:/opt/notecove/bin"

# Windows
# Add C:\Program Files\Notecove\bin to your PATH
```
````

## Quick Start

### 1. Initialize Your Project

```bash
# List available profiles
notecove profiles

# Initialize in your project directory
notecove init --profile <profile-id> --project <slug-prefix>
```

This creates a `.notecove` file and requests authorization from the desktop app.

### 2. Approve in Desktop App

When you run `notecove init`, the desktop app will show an approval dialog. Click "Allow" to grant CLI access.

### 3. Start Using Commands

```bash
# List tasks
notecove task list

# Create a task
notecove task create "Fix login bug" --type bug --priority 4

# Show ready tasks
notecove task ready
```

## Task Commands

### Create Task

```bash
notecove task create <title> [options]

Options:
  --type <type>      Task type (e.g., bug, feature)
  --priority <1-5>   Task priority
  --parent <slug>    Parent task slug
  --folder <id>      Target folder
```

### Show Task

```bash
notecove task show <slug>

Options:
  --json             Output as JSON
```

### Change Task

Update any task property with a single command:

```bash
notecove task change <slug> [options]

Options:
  --state <state>           Change state
  --priority <1-5>          Change priority
  --type <type>             Change type
  --color <color>           Change color
  --parent <slug>           Set parent task
  --no-parent               Remove parent
  --block <slug>            Add blocking task
  --unblock <slug>          Remove blocking task
  --discovered-from <slug>  Link to source task
```

### List Tasks

```bash
notecove task list [options]

Options:
  --project <slug>   Filter by project
  --state <state>    Filter by state
  --type <type>      Filter by type
  --priority <n>     Filter by priority
  --json             Output as JSON
  --limit <n>        Limit results (default: 50)
```

### Search Tasks

```bash
notecove task search <query> [options]

Options:
  --project <slug>   Limit to project
  --json             Output as JSON
```

### Ready Tasks

Show tasks that are ready to work on (not blocked, not completed):

```bash
notecove task ready [options]

Options:
  --project <slug>   Filter by project
  --priority <n>     Minimum priority
```

### Task Comments

```bash
# Add a comment
notecove task comment <slug> "<message>"

# List comments
notecove task comments <slug>
```

## Project Commands

Projects are read-only from CLI. Create and configure them in the desktop app.

```bash
# List projects
notecove project list

# Show project details
notecove project show <slug>
```

## Note Commands

Access notes within configured folders:

```bash
# List notes
notecove note list [--folder <id>] [--recursive]

# Show note
notecove note show <id> [--content]

# Create note
notecove note create <title> [--folder <id>] [--content "<text>"]

# Edit note
notecove note edit <id> [--title "<title>"] [--content "<text>"]

# Search notes
notecove note search <query>
```

## Folder Commands

```bash
# List folders
notecove folder list [--tree]

# Show folder
notecove folder show <id>

# Create folder
notecove folder create <name> [--parent <id>]
```

## Configuration

### The .notecove File

The `.notecove` file stores your CLI configuration:

```json
{
  "profileId": "your-profile-id",
  "projectSlugPrefix": "myproj",
  "sharedSecret": "..."
}
```

### Command-Line Overrides

Skip the config file with explicit options:

```bash
notecove --profile <id> --project <slug> task list
```

## Folder Access Control

By default, CLI access is limited. Configure folder access in:

**Settings → CLI Access → Configure Folders**

Options:

- Allow access to all folders
- Allow access to specific folders only

## Integration with Claude Code

Add this to your `CLAUDE.md`:

```markdown
## Task Management

Use the Notecove CLI to manage tasks:

- Check ready tasks: `notecove task ready`
- Mark task in progress: `notecove task change <slug> --state doing`
- Mark task complete: `notecove task change <slug> --state done`
- Add blockers: `notecove task change <slug> --block <other-slug>`
```

## Output Formats

Most commands support `--json` for machine-readable output:

```bash
notecove task list --json | jq '.[] | .slug'
```

## Troubleshooting

### "No running Notecove instance"

Make sure Notecove is running on your desktop.

### "Access denied"

1. Check that CLI is authorized in Settings → CLI Access
2. Verify folder access permissions
3. Re-run `notecove init` if needed

### "Task not found"

Use a more specific slug. If ambiguous, the CLI will show matching tasks.

````

- [ ] 🟥 Create CLI feature page
- [ ] 🟥 Document all task commands
- [ ] 🟥 Document note/folder commands
- [ ] 🟥 Add Claude Code integration example
- [ ] 🟥 Add troubleshooting section
- [ ] 🟥 Update plan docs

### 11.3.2: Create CLI Reference Page

File: `website/reference/cli.md`

```markdown
---
title: CLI Reference
description: Complete command reference for the Notecove CLI
---

# CLI Reference

Complete reference for all Notecove CLI commands.

## Global Options

| Option | Description |
|--------|-------------|
| `--profile <id>` | Override profile ID |
| `--project <slug>` | Override project slug |
| `--help` | Show help |
| `--version` | Show version |

## Commands

### notecove init

Initialize CLI in current directory.

````

notecove init --profile <id> --project <slug>

```

### notecove profiles

List available Notecove profiles.

```

notecove profiles

```

### notecove task

Task management commands.

| Subcommand | Description |
|------------|-------------|
| `create <title>` | Create new task |
| `show <slug>` | Show task details |
| `delete <slug>` | Delete task |
| `change <slug>` | Update task |
| `list` | List tasks |
| `search <query>` | Search tasks |
| `ready` | Show ready tasks |
| `comment <slug> <msg>` | Add comment |
| `comments <slug>` | List comments |

### notecove project

Project commands (read-only).

| Subcommand | Description |
|------------|-------------|
| `list` | List projects |
| `show <slug>` | Show project details |

### notecove note

Note management commands.

| Subcommand | Description |
|------------|-------------|
| `list` | List notes |
| `show <id>` | Show note |
| `create <title>` | Create note |
| `edit <id>` | Update note |
| `delete <id>` | Delete note |
| `search <query>` | Search notes |

### notecove folder

Folder management commands.

| Subcommand | Description |
|------------|-------------|
| `list` | List folders |
| `show <id>` | Show folder |
| `create <name>` | Create folder |
| `delete <id>` | Delete folder |

## Exit Codes

| Code | Meaning |
|------|---------|
| 0 | Success |
| 1 | General error |
| 2 | Invalid arguments |
| 3 | Access denied |
| 4 | Not found |
```

- [ ] 🟥 Create CLI reference page
- [ ] 🟥 Document all commands
- [ ] 🟥 Document exit codes
- [ ] 🟥 Update plan docs

---

## 11.4: Kanban Documentation

### 11.4.1: Create Kanban Feature Page

File: `website/features/kanban.md`

```markdown
---
title: Kanban Boards
description: Visual workflow management with drag-and-drop
---

# Kanban Boards

Visualize and manage your workflow with Kanban boards in Notecove.

## State-Based Boards

The default board type automatically creates columns from your project's states.

### How It Works

1. Each state becomes a column
2. Tasks appear in their current state's column
3. Drag a task to change its state
4. Column order matches state order

### Customizing States

1. Go to Settings → Projects
2. Select your project
3. Edit states to change columns

## Custom Boards

Create specialized views with filter-based columns.

### Creating a Custom Board

1. Open your project
2. Click the board selector dropdown
3. Click "New Board"
4. Choose "Custom" board type
5. Add columns with filters

### Column Filters

Each column can filter by:

- Task state
- Priority
- Task type
- Assignee (coming soon)
- Custom fields (coming soon)

### Example: Sprint Board

Create a board for your current sprint:

| Column      | Filter                           |
| ----------- | -------------------------------- |
| To Do       | State = TODO, Priority >= 3      |
| In Progress | State = DOING                    |
| Review      | State = REVIEW                   |
| Done        | State = DONE, Modified this week |

## Working with Boards

### Drag and Drop

- **Move between columns**: Changes the task's state (state-based) or properties (custom)
- **Reorder within column**: Coming soon

### Task Cards

Cards show key information:

- Slug and title
- Priority indicator
- Type badge
- Blocked indicator
- Subtask count

### Quick Actions

Right-click a card to:

- Open task details
- Change priority
- Add a blocker
- Copy slug

## Board Settings

Configure each board:

- Board name
- Column colors
- Default filters
- Card display options

## Multiple Boards

Create as many boards as you need:

- Sprint board
- Backlog board
- Bug triage board
- Team-specific boards

## iOS Kanban

Full Kanban support on iOS:

- Horizontal scrolling columns
- Drag and drop with gestures
- Same board configurations sync automatically

![iOS Kanban Screenshot](/screenshots/ios-kanban.png)
```

- [ ] 🟥 Create Kanban feature page
- [ ] 🟥 Document state-based boards
- [ ] 🟥 Document custom boards
- [ ] 🟥 Add screenshots
- [ ] 🟥 Update plan docs

---

## 11.5: Virtual Folders Documentation

### 11.5.1: Create Virtual Folders Page

File: `website/features/smart-folders.md`

```markdown
---
title: Smart Folders
description: Saved searches and filters for quick access
---

# Smart Folders

Smart Folders (virtual folders) are saved search and filter configurations that automatically show matching items.

## Creating a Smart Folder

1. Click the + button in the Smart Folders section
2. Name your folder
3. Choose an icon
4. Configure filters
5. Configure sorting
6. Save

## Filter Options

### Item Types

Choose what to include:

- Notes only
- Tasks only
- Both notes and tasks

### Folder Scope

- All folders
- Specific folders
- Include or exclude subfolders

### Text Search

Search within:

- Titles
- Content
- Tags

### Date Filters

Filter by:

- Created date
- Modified date

### Task Filters

When including tasks:

- Project
- State (active/completed)
- Priority range
- Task type
- Has blockers
- Has children

## Sort Options

Sort results by:

- Modified date (newest/oldest)
- Created date
- Title (A-Z/Z-A)
- Priority (high/low)
- State

## Examples

### High Priority Tasks
```

Type: Tasks only
Priority: 4-5
State: Not completed
Sort: Priority (high first)

```

### Recent Work

```

Type: All
Modified: Last 7 days
Sort: Modified (newest)

```

### Project Backlog

```

Type: Tasks only
Project: myproj
State: TODO
Sort: Priority (high first)

```

## Using Smart Folders

- Click a smart folder to see matching items
- Results update automatically
- Use for quick access to common views
- Share folder configurations (coming soon)
```

- [ ] 🟥 Create smart folders documentation
- [ ] 🟥 Document filter options
- [ ] 🟥 Add examples
- [ ] 🟥 Update plan docs

---

## 11.6: Build and Deploy

### 11.6.1: Build Documentation

```bash
# Build website
pnpm --filter @notecove/website build

# Preview locally
pnpm --filter @notecove/website preview
```

- [ ] 🟥 Build documentation
- [ ] 🟥 Preview locally
- [ ] 🟥 Fix any broken links
- [ ] 🟥 Update plan docs

### 11.6.2: Add Screenshots

Capture final screenshots:

```
website/public/screenshots/
  task-tracking/
    kanban-board.png
    task-card.png
    task-detail.png
    project-settings.png
    task-relationships.png
    create-task.png
  kanban/
    state-board.png
    custom-board.png
    drag-drop.png
  cli/
    terminal-example.png
    init-flow.png
  smart-folders/
    create-folder.png
    filter-builder.png
  ios/
    kanban.png
    task-detail.png
    project-list.png
```

- [ ] 🟥 Capture desktop screenshots
- [ ] 🟥 Capture iOS screenshots
- [ ] 🟥 Capture CLI screenshots
- [ ] 🟥 Optimize images
- [ ] 🟥 Update plan docs

### 11.6.3: Review and Polish

- [ ] 🟥 Review all new pages
- [ ] 🟥 Check for broken links
- [ ] 🟥 Verify screenshots display correctly
- [ ] 🟥 Test mobile responsiveness
- [ ] 🟥 Spell check all content
- [ ] 🟥 Update plan docs

---

## File Summary

New documentation files:

```
website/
  features/
    task-tracking.md
    kanban.md
    cli.md
    smart-folders.md
  reference/
    cli.md
  public/
    screenshots/
      task-tracking/
        *.png
      kanban/
        *.png
      cli/
        *.png
      smart-folders/
        *.png
      ios/
        *.png
```

Modified files:

```
website/
  .vitepress/config.ts  (navigation updates)
  index.md              (landing page updates)
  features/
    desktop.md          (task management section)
    ios.md              (task management section)
```

---

## Completion Checklist

- [ ] Task tracking feature page complete
- [ ] Kanban documentation complete
- [ ] CLI documentation complete
- [ ] Smart folders documentation complete
- [ ] Desktop features updated
- [ ] iOS features updated
- [ ] Landing page updated
- [ ] Navigation updated
- [ ] All screenshots captured
- [ ] Website builds successfully
- [ ] All links working
- [ ] PLAN.md updated with progress
