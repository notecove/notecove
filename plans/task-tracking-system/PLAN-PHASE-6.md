# Phase 6: CLI Task Commands - Detailed Plan

**Status:** 🟨 40% Complete (basic commands work, many planned features missing)
**Parent:** [PLAN.md](./PLAN.md)
**Depends on:** [Phase 5](./PLAN-PHASE-5.md)

**Commits:**

- `1f49e042` - Phase 6.1: Basic task commands (create, list, show) - partial
- `cb0569dd` - Phase 6.2: Task change command - partial (missing many flags)
- `70dd9554` - Phase 6.3: Advanced search/list & ready command - partial
- `6573f566` - Phase 6.5: Comment commands (read-only) - partial (list only, no add)
- `dbc2bcae` - Bug fix: Socket directory creation
- `cd1f5685` - Bug fix: Slug formatting in responses
- (Phase 6.6 commit pending) - Project commands - partial (basic list/show only)

---

## Overview

This phase implements CLI task commands - **NOTE: Many planned features not yet implemented**

**Implemented (basic versions):**

- ✅ Task create (missing --parent option)
- ✅ Task show (missing slug resolution, relationships)
- ✅ Task list (missing --project, --type, --folder filters)
- ✅ Task change (missing --color, --parent, --block, --unblock, --discovered-from)
- ✅ Task search (missing matched content snippets)
- ✅ Task ready (missing circular warnings, grouping)
- ✅ Task comments (list only, no add command)
- ✅ Project list/show (basic, missing states/types details)

**Not Implemented:**

- ❌ Task delete command
- ❌ Slug resolution/ambiguity handling
- ❌ Relationship commands (parent, blockers, discovered-from)
- ❌ Output utilities (coloredDot, priorityBars, etc.)
- ❌ No-config operation (--profile/--project overrides)
- ❌ Tests for any commands

---

## 6.1: Task CRUD Commands

### 6.1.1: Create Task Command

File: `packages/cli/src/commands/task/create.ts`

```typescript
import { Command } from 'commander';
import { getConfigOrFail, getClient } from '../../utils';
import chalk from 'chalk';

export const createCommand = new Command('create')
  .description('Create a new task')
  .argument('<title>', 'Task title')
  .option('--type <type>', 'Task type (e.g., bug, feature, chore)')
  .option('--priority <n>', 'Priority (1-5)', parseInt)
  .option('--parent <slug>', 'Parent task slug')
  .option('--folder <id>', 'Folder ID')
  .action(async (title, options) => {
    const { config } = getConfigOrFail();
    const client = getClient(config);

    try {
      const task = await client.createTask({
        title,
        projectSlugPrefix: config.projectSlugPrefix,
        typeId: options.type,
        priority: options.priority,
        parentTaskId: options.parent ? await resolveSlug(client, options.parent) : undefined,
        folderId: options.folder,
      });

      console.log(chalk.green('✓ Task created'));
      console.log(`  Slug: ${chalk.cyan(task.slug.short)}`);
      console.log(`  Title: ${task.title}`);
      console.log(`  State: ${task.stateName}`);
    } catch (err) {
      console.error(chalk.red('Failed to create task:'), err.message);
      process.exit(1);
    }
  });

async function resolveSlug(client: APIClient, slugInput: string): Promise<UUID> {
  const result = await client.resolveSlug(slugInput);

  if (result.type === 'not_found') {
    throw new Error(`Task not found: ${slugInput}`);
  }

  if (result.type === 'ambiguous') {
    console.log(chalk.yellow('Ambiguous slug. Did you mean one of these?'));
    for (const match of result.matches) {
      console.log(`  ${chalk.cyan(match.slug.short)} - ${match.title}`);
    }
    process.exit(1);
  }

  return result.matches[0].taskId;
}
```

- [x] ✅ Create `create.ts` command
- [x] ✅ Accept title as argument
- [x] ⚠️ Support --type, --priority, --folder options (has these, but missing --parent)
- [ ] 🟥 Support --description option (ADDED but not in original plan)
- [ ] 🟥 Resolve parent slug if provided (not implemented)
- [x] ✅ Display created task info
- [x] ✅ Update plan docs

**Actually implemented:**

- Has: --type, --priority, --folder, --description
- Missing: --parent (no slug resolution implemented anywhere)

### 6.1.2: Show Task Command

File: `packages/cli/src/commands/task/show.ts`

```typescript
export const showCommand = new Command('show')
  .description('Show task details')
  .argument('<slug>', 'Task slug (e.g., myproj-abc)')
  .option('--json', 'Output as JSON')
  .action(async (slug, options) => {
    const { config } = getConfigOrFail();
    const client = getClient(config);

    try {
      const taskId = await resolveSlug(client, slug);
      const task = await client.getTask(taskId);

      if (options.json) {
        console.log(JSON.stringify(task, null, 2));
        return;
      }

      console.log(chalk.bold(task.title));
      console.log(chalk.dim(`Slug: ${task.slug.full}`));
      console.log('');
      console.log(`State:    ${coloredState(task.stateName, task.stateColor)}`);
      console.log(`Priority: ${priorityDisplay(task.priority)}`);
      console.log(`Type:     ${task.typeName || 'None'}`);
      console.log(`Project:  ${task.projectName}`);
      console.log(`Folder:   ${task.folderPath || 'Root'}`);
      console.log('');
      console.log(`Created:  ${formatDate(task.created)}`);
      console.log(`Modified: ${formatDate(task.modified)}`);

      if (task.parentTaskId) {
        console.log('');
        console.log(`Parent: ${chalk.cyan(task.parentSlug)} - ${task.parentTitle}`);
      }

      if (task.childCount > 0) {
        console.log('');
        console.log(chalk.bold(`Subtasks (${task.childCount}):`));
        const children = await client.getChildTasks(taskId);
        for (const child of children) {
          console.log(`  ${child.slug.short} - ${child.title}`);
        }
      }

      if (task.blockerCount > 0) {
        console.log('');
        console.log(chalk.bold(`Blocked by (${task.blockerCount}):`));
        const blockers = await client.getBlockingTasks(taskId);
        for (const blocker of blockers) {
          const status = blocker.isTerminal ? chalk.green('✓') : chalk.yellow('○');
          console.log(`  ${status} ${blocker.slug.short} - ${blocker.title}`);
        }
      }

      if (task.description) {
        console.log('');
        console.log(chalk.bold('Description:'));
        console.log(task.description);
      }
    } catch (err) {
      console.error(chalk.red('Error:'), err.message);
      process.exit(1);
    }
  });
```

- [x] ✅ Create `show.ts` command
- [ ] 🟥 Resolve slug with ambiguity handling (not implemented - takes raw ID/slug)
- [x] ⚠️ Display all task fields (basic fields only)
- [ ] 🟥 Show relationships (parent, children, blockers) (not implemented)
- [x] ✅ Support --json output
- [x] ✅ Update plan docs

**Actually implemented:**

- Takes task ID or slug as argument (no resolution)
- Shows: title, slug, state, priority, type, project, created, modified, description
- Missing: parent display, children list, blockers list

### 6.1.3: Delete Task Command

```typescript
export const deleteCommand = new Command('delete')
  .description('Delete a task')
  .argument('<slug>', 'Task slug')
  .option('--force', 'Skip confirmation')
  .action(async (slug, options) => {
    const { config } = getConfigOrFail();
    const client = getClient(config);

    const taskId = await resolveSlug(client, slug);
    const task = await client.getTask(taskId);

    if (!options.force) {
      const confirm = await promptConfirm(`Delete task "${task.title}" (${task.slug.short})?`);
      if (!confirm) {
        console.log('Cancelled.');
        return;
      }
    }

    await client.deleteTask(taskId);
    console.log(chalk.green('✓ Task deleted'));
  });
```

- [ ] 🟥 Create `delete.ts` command (NOT IMPLEMENTED)
- [ ] 🟥 Confirmation prompt (NOT IMPLEMENTED)
- [ ] 🟥 --force to skip confirmation (NOT IMPLEMENTED)
- [ ] 🟥 Update plan docs

**Status: NOT IMPLEMENTED**

### 6.1.4: Handle Ambiguous Slugs

```typescript
// Shared utility
export async function resolveSlugOrExit(client: APIClient, slugInput: string): Promise<UUID> {
  const result = await client.resolveSlug(slugInput);

  switch (result.type) {
    case 'exact':
      return result.matches[0].taskId;

    case 'not_found':
      console.error(chalk.red(`Task not found: ${slugInput}`));
      process.exit(1);

    case 'ambiguous':
      console.log(chalk.yellow('Ambiguous slug. Matches:'));
      console.log('');
      for (const match of result.matches) {
        console.log(`  ${chalk.cyan(match.slug.short)}  ${match.title}`);
      }
      console.log('');
      console.log('Please use a more specific slug.');
      process.exit(1);
  }
}
```

- [ ] 🟥 Create shared `resolveSlugOrExit` utility (NOT IMPLEMENTED)
- [ ] 🟥 Display matches for ambiguous slugs (NOT IMPLEMENTED)
- [ ] 🟥 Show both slug and title (NOT IMPLEMENTED)
- [ ] 🟥 Update plan docs

**Status: NOT IMPLEMENTED** - Commands use workaround (list all tasks, find by slug)

### 6.1.5: Write Tests

- [ ] 🟥 Test create task with minimal input (NOT IMPLEMENTED)
- [ ] 🟥 Test create task with all options (NOT IMPLEMENTED)
- [ ] 🟥 Test show task displays info (NOT IMPLEMENTED)
- [ ] 🟥 Test show task JSON output (NOT IMPLEMENTED)
- [ ] 🟥 Test delete task with confirmation (NOT IMPLEMENTED)
- [ ] 🟥 Test ambiguous slug handling (NOT IMPLEMENTED)
- [ ] 🟥 Update plan docs

**Status: NO TESTS IMPLEMENTED**

---

## 6.2: Task Change Command

### 6.2.1: Create Unified Change Command

File: `packages/cli/src/commands/task/change.ts`

```typescript
export const changeCommand = new Command('change')
  .description('Update task properties')
  .argument('<slug>', 'Task slug')
  .option('--state <state>', 'Change state')
  .option('--priority <n>', 'Change priority (1-5)', parseInt)
  .option('--type <type>', 'Change type')
  .option('--color <color>', 'Change color')
  .option('--parent <slug>', 'Set parent task')
  .option('--no-parent', 'Remove parent task')
  .option('--block <slug>', 'Add blocking task (can use multiple times)', collect, [])
  .option('--unblock <slug>', 'Remove blocking task (can use multiple times)', collect, [])
  .option('--discovered-from <slug>', 'Add discovered-from relationship')
  .action(async (slug, options) => {
    const { config } = getConfigOrFail();
    const client = getClient(config);

    const taskId = await resolveSlugOrExit(client, slug);

    const updates: TaskUpdate = {};
    const relationshipChanges: RelationshipChange[] = [];

    // Field updates
    if (options.state) updates.stateId = options.state;
    if (options.priority) updates.priority = options.priority;
    if (options.type) updates.typeId = options.type;
    if (options.color) updates.color = options.color;

    // Parent task
    if (options.parent === false) {
      updates.parentTaskId = null;
    } else if (options.parent) {
      updates.parentTaskId = await resolveSlugOrExit(client, options.parent);
    }

    // Blocking relationships
    for (const blockerSlug of options.block) {
      const blockerId = await resolveSlugOrExit(client, blockerSlug);
      relationshipChanges.push({ type: 'addBlocker', relatedTaskId: blockerId });
    }

    for (const blockerSlug of options.unblock) {
      const blockerId = await resolveSlugOrExit(client, blockerSlug);
      relationshipChanges.push({ type: 'removeBlocker', relatedTaskId: blockerId });
    }

    // Discovered-from
    if (options.discoveredFrom) {
      const sourceId = await resolveSlugOrExit(client, options.discoveredFrom);
      relationshipChanges.push({ type: 'addDiscoveredFrom', relatedTaskId: sourceId });
    }

    // Apply changes
    if (Object.keys(updates).length > 0) {
      await client.updateTask(taskId, updates);
    }

    for (const change of relationshipChanges) {
      await client.updateTaskRelationship(taskId, change);
    }

    // Show result
    const task = await client.getTask(taskId);
    console.log(chalk.green('✓ Task updated'));
    console.log(`  ${task.slug.short}: ${task.title}`);
    console.log(`  State: ${task.stateName}`);
    console.log(`  Priority: ${task.priority}`);
  });

// Helper to collect multiple values
function collect(value: string, previous: string[]): string[] {
  return previous.concat([value]);
}
```

- [x] ✅ Create `change.ts` command
- [x] ⚠️ Support --state, --priority, --type (has these, missing --color)
- [x] ✅ Support --title (ADDED but not in original plan)
- [ ] 🟥 Support --color (NOT IMPLEMENTED)
- [ ] 🟥 Support --parent and --no-parent (NOT IMPLEMENTED)
- [ ] 🟥 Support --block and --unblock (repeatable) (NOT IMPLEMENTED)
- [ ] 🟥 Support --discovered-from (NOT IMPLEMENTED)
- [x] ✅ Display updated task info
- [x] ✅ Update plan docs

**Actually implemented:**

- Has: --title, --state, --priority, --type
- Missing: --color, --parent, --no-parent, --block, --unblock, --discovered-from
- Uses workaround: lists all tasks to find by slug (no proper slug resolution)

### 6.2.2: Write Tests

- [ ] 🟥 Test change state (NOT IMPLEMENTED)
- [ ] 🟥 Test change priority (NOT IMPLEMENTED)
- [ ] 🟥 Test set parent (NOT IMPLEMENTED)
- [ ] 🟥 Test remove parent (--no-parent) (NOT IMPLEMENTED)
- [ ] 🟥 Test add blocker (NOT IMPLEMENTED)
- [ ] 🟥 Test remove blocker (NOT IMPLEMENTED)
- [ ] 🟥 Test multiple changes at once (NOT IMPLEMENTED)
- [ ] 🟥 Update plan docs

**Status: NO TESTS IMPLEMENTED**

---

## 6.3: Task List/Search Commands

### 6.3.1: Create List Command

File: `packages/cli/src/commands/task/list.ts`

```typescript
export const listCommand = new Command('list')
  .description('List tasks')
  .option('--project <slug>', 'Filter by project')
  .option('--state <state>', 'Filter by state')
  .option('--type <type>', 'Filter by type')
  .option('--priority <n>', 'Filter by priority', parseInt)
  .option('--folder <id>', 'Filter by folder')
  .option('--json', 'Output as JSON')
  .option('--limit <n>', 'Limit results', parseInt, 50)
  .action(async (options) => {
    const { config } = getConfigOrFail();
    const client = getClient(config);

    const filter: TaskFilter = {
      projectSlugPrefix: options.project || config.projectSlugPrefix,
      stateId: options.state,
      typeId: options.type,
      priority: options.priority,
      folderId: options.folder,
      limit: options.limit,
    };

    const tasks = await client.listTasks(filter);

    if (options.json) {
      console.log(JSON.stringify(tasks, null, 2));
      return;
    }

    if (tasks.length === 0) {
      console.log(chalk.dim('No tasks found.'));
      return;
    }

    console.log(chalk.bold(`Tasks (${tasks.length}):\n`));

    for (const task of tasks) {
      const stateIndicator = coloredDot(task.stateColor);
      const blockedIndicator = task.hasUncompletedBlockers ? chalk.yellow(' ⚠') : '';
      console.log(
        `${stateIndicator} ${chalk.cyan(task.slug.short.padEnd(15))} ` +
          `${priorityBars(task.priority)} ` +
          `${task.title}${blockedIndicator}`
      );
    }
  });
```

- [x] ✅ Create `list.ts` command
- [x] ⚠️ Support filter options (has --state, --priority, --limit; missing --project, --type, --folder)
- [x] ✅ Default to current project from config
- [x] ⚠️ Simple list output (not table-style as in plan)
- [x] ✅ JSON output option
- [x] ✅ Update plan docs

**Actually implemented:**

- Has: --state, --priority, --limit, --json
- Missing: --project (always uses config), --type, --folder
- Output: Simple list, not table-style with colored dots/priority bars as in plan

### 6.3.2: Create Search Command

```typescript
export const searchCommand = new Command('search')
  .description('Search tasks by text')
  .argument('<query>', 'Search query')
  .option('--project <slug>', 'Filter by project')
  .option('--json', 'Output as JSON')
  .action(async (query, options) => {
    const { config } = getConfigOrFail();
    const client = getClient(config);

    const tasks = await client.searchTasks(query, {
      projectSlugPrefix: options.project || config.projectSlugPrefix,
    });

    if (options.json) {
      console.log(JSON.stringify(tasks, null, 2));
      return;
    }

    if (tasks.length === 0) {
      console.log(chalk.dim('No matching tasks.'));
      return;
    }

    console.log(chalk.bold(`Search results for "${query}":\n`));
    for (const task of tasks) {
      console.log(`${chalk.cyan(task.slug.short)} - ${task.title}`);
      if (task.matchedContent) {
        console.log(chalk.dim(`  ...${task.matchedContent}...`));
      }
    }
  });
```

- [x] ✅ Create `search.ts` command
- [x] ✅ Full-text search in title and content
- [ ] 🟥 Show matched content snippets (NOT IMPLEMENTED - just shows title)
- [x] ⚠️ Filter by project (uses config, has additional filters)
- [x] ✅ Update plan docs

**Actually implemented:**

- Has: query argument, --json, --state, --priority, --limit
- Uses projectSlugPrefix from config
- Missing: matched content snippets display

### 6.3.3: Write Tests

- [ ] 🟥 Test list with no filters (NOT IMPLEMENTED)
- [ ] 🟥 Test list with state filter (NOT IMPLEMENTED)
- [ ] 🟥 Test list JSON output (NOT IMPLEMENTED)
- [ ] 🟥 Test search finds by title (NOT IMPLEMENTED)
- [ ] 🟥 Test search finds by content (NOT IMPLEMENTED)
- [ ] 🟥 Update plan docs

**Status: NO TESTS IMPLEMENTED**

---

## 6.4: Ready Command

### 6.4.1: Create Ready Command

File: `packages/cli/src/commands/task/ready.ts`

```typescript
export const readyCommand = new Command('ready')
  .description('Show tasks ready to work on')
  .option('--project <slug>', 'Filter by project')
  .option('--priority <n>', 'Minimum priority', parseInt)
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { config } = getConfigOrFail();
    const client = getClient(config);

    const result = await client.getReadyTasks({
      projectSlugPrefix: options.project || config.projectSlugPrefix,
      minPriority: options.priority,
    });

    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
      return;
    }

    // Show circular blocking warnings
    if (result.circularWarnings.length > 0) {
      console.log(chalk.yellow.bold('⚠ Circular blocking detected:'));
      for (const warning of result.circularWarnings) {
        console.log(chalk.yellow(`  ${warning.slug} - ${warning.title}`));
      }
      console.log('');
    }

    if (result.tasks.length === 0) {
      console.log(chalk.dim('No tasks are ready to work on.'));
      console.log(chalk.dim('All tasks are either completed or blocked.'));
      return;
    }

    console.log(chalk.bold(`Ready tasks (${result.tasks.length}):\n`));

    // Group by priority
    const byPriority = groupBy(result.tasks, (t) => t.priority);
    for (const priority of [5, 4, 3, 2, 1]) {
      const tasks = byPriority[priority] || [];
      if (tasks.length === 0) continue;

      console.log(chalk.bold(`Priority ${priority}:`));
      for (const task of tasks) {
        console.log(`  ${chalk.cyan(task.slug.short)} - ${task.title}`);
      }
      console.log('');
    }
  });
```

- [x] ✅ Create `ready.ts` command
- [x] ✅ Show tasks not terminal and not blocked
- [ ] 🟥 Show circular blocking warnings (NOT IMPLEMENTED)
- [ ] 🟥 Group by priority (NOT IMPLEMENTED - simple list)
- [x] ⚠️ Filter by project (uses config, no --project flag)
- [x] ✅ Update plan docs

**Actually implemented:**

- Has: --priority, --limit, --json
- Shows simple list of ready tasks
- Missing: --project flag, circular warnings, priority grouping

### 6.4.2: Write Tests

- [ ] 🟥 Test ready shows unblocked tasks (NOT IMPLEMENTED)
- [ ] 🟥 Test ready excludes completed tasks (NOT IMPLEMENTED)
- [ ] 🟥 Test ready excludes blocked tasks (NOT IMPLEMENTED)
- [ ] 🟥 Test circular warning displayed (NOT IMPLEMENTED)
- [ ] 🟥 Update plan docs

**Status: NO TESTS IMPLEMENTED**

---

## 6.5: Task Comment Commands

### 6.5.1: Create Comment Command

File: `packages/cli/src/commands/task/comment.ts`

```typescript
export const commentCommand = new Command('comment')
  .description('Add a comment to a task')
  .argument('<slug>', 'Task slug')
  .argument('<message>', 'Comment text')
  .action(async (slug, message) => {
    const { config } = getConfigOrFail();
    const client = getClient(config);

    const taskId = await resolveSlugOrExit(client, slug);
    await client.addComment(taskId, message);

    console.log(chalk.green('✓ Comment added'));
  });
```

```typescript
export const commentsCommand = new Command('comments')
  .description('List comments on a task')
  .argument('<slug>', 'Task slug')
  .action(async (slug) => {
    const { config } = getConfigOrFail();
    const client = getClient(config);

    const taskId = await resolveSlugOrExit(client, slug);
    const comments = await client.getComments(taskId);

    if (comments.length === 0) {
      console.log(chalk.dim('No comments.'));
      return;
    }

    for (const comment of comments) {
      console.log(chalk.bold(`${comment.authorName} - ${formatDate(comment.created)}`));
      console.log(comment.content);
      console.log('');

      for (const reply of comment.replies) {
        console.log(chalk.dim(`  ${reply.authorName} - ${formatDate(reply.created)}`));
        console.log(`  ${reply.content}`);
        console.log('');
      }
    }
  });
```

- [ ] 🟥 Create `comment.ts` command (add comment) (NOT IMPLEMENTED - not supported by CLI, requires Yjs)
- [x] ✅ Create `comments.ts` command (list comments)
- [x] ✅ Display comment threads with replies
- [x] ✅ Update plan docs

**Actually implemented:**

- `comments` command: lists comment threads with replies, author info, resolved status
- `comment` command: NOT IMPLEMENTED (requires Yjs text anchoring, not suitable for CLI)

### 6.5.2: Write Tests

- [ ] 🟥 Test adding comment (NOT IMPLEMENTED)
- [ ] 🟥 Test listing comments (NOT IMPLEMENTED)
- [ ] 🟥 Update plan docs

**Status: NO TESTS IMPLEMENTED**

---

## 6.6: Project Commands (Read-Only)

### 6.6.1: Create Project List Command

File: `packages/cli/src/commands/project/list.ts`

```typescript
export const listCommand = new Command('list')
  .description('List all projects')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    const { config } = getConfigOrFail();
    const client = getClient(config);

    const projects = await client.listProjects();

    if (options.json) {
      console.log(JSON.stringify(projects, null, 2));
      return;
    }

    console.log(chalk.bold('Projects:\n'));
    for (const project of projects) {
      const archived = project.deleted ? chalk.dim(' (archived)') : '';
      console.log(`  ${chalk.cyan(project.slugPrefix.padEnd(12))} ${project.name}${archived}`);
    }
  });
```

- [x] ✅ Create `project/list.ts` command
- [x] ✅ Show slug prefix and name
- [x] ⚠️ Show task statistics (ADDED - not in plan, but no archived indication)
- [ ] 🟥 Indicate archived projects (NOT IMPLEMENTED)
- [x] ✅ Update plan docs

**Actually implemented:**

- Shows: slug prefix, name, active task count, total task count, state count, type count
- Has: --json option
- Missing: archived/deleted indication

### 6.6.2: Create Project Show Command

```typescript
export const showCommand = new Command('show')
  .description('Show project details')
  .argument('<slug>', 'Project slug prefix')
  .option('--json', 'Output as JSON')
  .action(async (slug, options) => {
    const { config } = getConfigOrFail();
    const client = getClient(config);

    const project = await client.getProject(slug);

    if (options.json) {
      console.log(JSON.stringify(project, null, 2));
      return;
    }

    console.log(chalk.bold(project.name));
    console.log(`Slug: ${project.slugPrefix}`);
    console.log(`Tasks: ${project.taskCount}`);
    console.log('');
    console.log('States:');
    for (const state of project.states) {
      const terminal = state.isTerminal ? ' (terminal)' : '';
      console.log(`  ${coloredDot(state.color)} ${state.name}${terminal}`);
    }
    console.log('');
    console.log('Types:');
    for (const type of project.types) {
      console.log(`  ${type.name}`);
    }
  });
```

- [x] ✅ Create `project/show.ts` command
- [x] ✅ Display project details (name, slug, task stats, metadata)
- [x] ⚠️ Show state/type counts (PARTIAL - only counts, not actual state/type details)
- [x] ✅ Update plan docs

**Actually implemented:**

- Shows: name, slug, active/total task counts, state count, type count, created/modified dates
- Has: --json option
- Missing: actual state names/colors/isTerminal, actual type names (only shows counts)

### 6.6.3: Wire Up Project Command

File: `packages/cli/src/commands/project/index.ts`

```typescript
import { Command } from 'commander';
import { listCommand } from './list';
import { showCommand } from './show';

export const projectCommand = new Command('project').description('Project management (read-only)');

projectCommand.addCommand(listCommand);
projectCommand.addCommand(showCommand);
```

- [x] ✅ Create project command group
- [x] ✅ Note: no create/delete (read-only)
- [x] ✅ Update plan docs

**Status: IMPLEMENTED**

---

## 6.7: No-Config Operation

### 6.7.1: Support Override Options

Update all commands to support overrides:

```typescript
// Global options
program
  .option('--profile <id>', 'Override profile ID')
  .option('--project <slug>', 'Override project slug');

// In each command
export function getEffectiveConfig(options: { profile?: string; project?: string }) {
  // Try config file first
  const fileConfig = findNotecoveConfig();

  // Apply overrides
  return {
    profileId: options.profile || fileConfig?.config.profileId,
    projectSlugPrefix: options.project || fileConfig?.config.projectSlugPrefix,
    sharedSecret: fileConfig?.config.sharedSecret,
  };
}
```

- [ ] 🟥 Add --profile and --project to global options (NOT IMPLEMENTED)
- [ ] 🟥 Update `getEffectiveConfig` to use overrides (NOT IMPLEMENTED)
- [ ] 🟥 Handle case with no config file (NOT IMPLEMENTED)
- [ ] 🟥 Update plan docs

**Status: NOT IMPLEMENTED** - All commands require .notecove.json config file

### 6.7.2: Include Command in App Approval

When showing approval dialog, include the full command:

```typescript
// In CLIAuthDialog
const fullCommand = `notecove init --profile ${profileId} --project ${projectSlug}`;
console.log(`Command: ${fullCommand}`);
```

- [ ] 🟥 Display full command in approval dialog (NOT IMPLEMENTED)
- [ ] 🟥 Make it copyable (NOT IMPLEMENTED)
- [ ] 🟥 Update plan docs

**Status: NOT IMPLEMENTED**

### 6.7.3: Write Tests

- [ ] 🟥 Test command works with --profile --project (NOT IMPLEMENTED)
- [ ] 🟥 Test override takes precedence over config file (NOT IMPLEMENTED)
- [ ] 🟥 Update plan docs

**Status: NO TESTS IMPLEMENTED**

---

## 6.8: Wire Up All Commands

File: `packages/cli/src/commands/task/index.ts`

```typescript
import { Command } from 'commander';
import { createCommand } from './create';
import { showCommand } from './show';
import { deleteCommand } from './delete';
import { changeCommand } from './change';
import { listCommand } from './list';
import { searchCommand } from './search';
import { readyCommand } from './ready';
import { commentCommand, commentsCommand } from './comment';

export const taskCommand = new Command('task').description('Task management');

taskCommand.addCommand(createCommand);
taskCommand.addCommand(showCommand);
taskCommand.addCommand(deleteCommand);
taskCommand.addCommand(changeCommand);
taskCommand.addCommand(listCommand);
taskCommand.addCommand(searchCommand);
taskCommand.addCommand(readyCommand);
taskCommand.addCommand(commentCommand);
taskCommand.addCommand(commentsCommand);
```

- [x] ✅ Create task command group
- [x] ⚠️ Wire up implemented subcommands (missing delete, comment/add)
- [x] ✅ Update plan docs

**Actually wired up:**

- create, list, show, change, search, ready, comments (list only)

**Not wired up:**

- delete (not implemented)
- comment (add - not implemented)

---

## Output Utilities

File: `packages/cli/src/utils/output.ts`

```typescript
import chalk from 'chalk';

export function coloredDot(hexColor: string): string {
  return chalk.hex(hexColor)('●');
}

export function priorityBars(priority: number): string {
  const filled = '■'.repeat(priority);
  const empty = '□'.repeat(5 - priority);
  return chalk.yellow(filled) + chalk.dim(empty);
}

export function formatDate(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMins < 1) return 'just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString();
}

export function coloredState(name: string, hexColor: string): string {
  return chalk.hex(hexColor)(name);
}

export function groupBy<T>(
  items: T[],
  key: (item: T) => string | number
): Record<string | number, T[]> {
  return items.reduce(
    (acc, item) => {
      const k = key(item);
      if (!acc[k]) acc[k] = [];
      acc[k].push(item);
      return acc;
    },
    {} as Record<string | number, T[]>
  );
}
```

- [ ] 🟥 Create output utilities file (NOT IMPLEMENTED - utilities inline in commands)
- [ ] 🟥 Colored state display (NOT IMPLEMENTED)
- [ ] 🟥 Priority bars (NOT IMPLEMENTED)
- [ ] 🟥 Relative date formatting (NOT IMPLEMENTED - uses toLocaleString())
- [ ] 🟥 Update plan docs

**Status: NOT IMPLEMENTED** - Commands use inline chalk styling, no shared utilities

---

## File Summary

**Actually created files in `packages/cli/src/commands/`:**

- ✅ `task/create.ts` (partial)
- ✅ `task/show.ts` (partial)
- ❌ `task/delete.ts` (NOT CREATED)
- ✅ `task/change.ts` (partial)
- ✅ `task/list.ts` (partial)
- ✅ `task/search.ts` (partial)
- ✅ `task/ready.ts` (partial)
- ✅ `task/comments.ts` (list only, not "comment.ts" for adding)
- ✅ `task/index.ts`
- ✅ `project/list.ts` (basic)
- ✅ `project/show.ts` (basic)
- ✅ `project/index.ts`

**Modified files:**

- `packages/cli/src/types.ts` (added TaskResponse, ProjectResponse, etc.)
- `packages/cli/src/client/api-client.ts` (added task and project methods)
- `packages/cli/src/utils/index.ts` (created with getClient, getConfigOrFail)
- `packages/cli/src/index.ts` (wired up commands)
- `packages/desktop/src/main/cli-server/cli-server.ts` (added all endpoints)

**NOT created:**

- ❌ `packages/cli/src/utils/output.ts` (NOT CREATED - styling inline)
- ❌ `packages/cli/src/utils/slug.ts` (NOT CREATED - no slug resolution)

---

## Completion Checklist

- [x] ⚠️ Commands partially implemented (missing delete, relationship management, many flags)
- [ ] 🟥 All tests pass (NO TESTS IMPLEMENTED)
- [x] ✅ Help text is clear (for implemented commands)
- [x] ⚠️ Output is formatted (simple, not styled as in plan)
- [x] ✅ Error handling is user-friendly
- [x] ✅ PLAN.md updated with progress

## Summary: What's Missing

**Critical missing features:**

1. Slug resolution/ambiguity handling (affects all commands)
2. Task delete command
3. Relationship management (--parent, --block, --unblock, --discovered-from)
4. Many filter options (--project, --type, --folder)
5. Enhanced output (colored dots, priority bars, grouping)
6. No-config operation (--profile/--project overrides)
7. Tests for all commands
8. Showing actual states/types in project show (not just counts)

**What works:**

- Basic CRUD: create (partial), list (partial), show (partial), update (partial)
- Search tasks
- Get ready tasks
- List comments (read-only)
- List/show projects (basic)
