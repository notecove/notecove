#!/usr/bin/env node
/**
 * Debug CLI for task system
 *
 * Usage:
 *   node tools/task-debug.js project list
 *   node tools/task-debug.js project create <name> <slugPrefix>
 *   node tools/task-debug.js project show <slugPrefix>
 *   node tools/task-debug.js task list [--project <slug>]
 *   node tools/task-debug.js task create <title> --project <slug>
 *   node tools/task-debug.js task show <slug>
 *   node tools/task-debug.js task ready [--project <slug>]
 *
 * Environment:
 *   NC_DB_PATH - Override database path
 */

const Database = require('better-sqlite3');
const path = require('path');
const os = require('os');

// Determine database path
const dbPath =
  process.env.NC_DB_PATH ||
  path.join(
    os.homedir(),
    process.platform === 'darwin'
      ? 'Library/Application Support/Electron/notecove.db'
      : process.platform === 'win32'
        ? 'AppData/Roaming/Electron/notecove.db'
        : '.config/Electron/notecove.db'
  );

// Parse command-line flags
function parseFlags(args) {
  const flags = {};
  let i = 0;
  while (i < args.length) {
    if (args[i].startsWith('--')) {
      const key = args[i].slice(2);
      const value = args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true;
      flags[key] = value;
      i += value === true ? 1 : 2;
    } else {
      i++;
    }
  }
  return flags;
}

// Get positional args (non-flag)
function getPositionalArgs(args) {
  return args.filter((arg) => !arg.startsWith('--'));
}

// Format date
function formatDate(timestamp) {
  return new Date(timestamp).toLocaleString();
}

// List all projects
function listProjects(db) {
  const projects = db
    .prepare(
      `
    SELECT p.*,
      (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id) as task_count
    FROM projects p
    WHERE p.deleted = 0
    ORDER BY p.modified DESC
  `
    )
    .all();

  if (projects.length === 0) {
    console.log('\nNo projects found.');
    return;
  }

  console.log('\nProjects:');
  console.log('─'.repeat(80));
  for (const p of projects) {
    console.log(`Slug:     ${p.slug_prefix}`);
    console.log(`Name:     ${p.name}`);
    console.log(`ID:       ${p.id}`);
    console.log(`Tasks:    ${p.task_count}`);
    console.log(`Modified: ${formatDate(p.modified)}`);
    console.log('─'.repeat(80));
  }
}

// Create a project
function createProject(db, name, slugPrefix) {
  if (!name || !slugPrefix) {
    console.error('Usage: project create <name> <slugPrefix>');
    process.exit(1);
  }

  const slug = slugPrefix.toLowerCase();

  // Validate slug
  if (!/^[a-z0-9_]{1,10}$/.test(slug)) {
    console.error(
      'Error: Slug prefix must be 1-10 lowercase letters, numbers, or underscores'
    );
    process.exit(1);
  }

  // Get active SD
  const sd = db.prepare('SELECT id FROM storage_dirs WHERE is_active = 1').get();
  if (!sd) {
    console.error('Error: No active storage directory found');
    process.exit(1);
  }

  // Check if slug exists
  const existing = db
    .prepare('SELECT id FROM projects WHERE sd_id = ? AND slug_prefix = ?')
    .get(sd.id, slug);
  if (existing) {
    console.error(`Error: Slug prefix "${slug}" already exists`);
    process.exit(1);
  }

  const id = crypto.randomUUID();
  const now = Date.now();

  // Create project
  db.prepare(
    `
    INSERT INTO projects (id, sd_id, name, slug_prefix, default_folder_id, deleted, created, modified)
    VALUES (?, ?, ?, ?, NULL, 0, ?, ?)
  `
  ).run(id, sd.id, name, slug, now, now);

  // Create default states
  const defaultStates = [
    { id: 'todo', name: 'To Do', color: '#6B7280', isTerminal: false, order: 0 },
    { id: 'doing', name: 'Doing', color: '#3B82F6', isTerminal: false, order: 1 },
    { id: 'done', name: 'Done', color: '#22C55E', isTerminal: true, order: 2 },
  ];

  for (const state of defaultStates) {
    db.prepare(
      `
      INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
      VALUES (?, ?, ?, ?, ?, ?)
    `
    ).run(state.id, id, state.name, state.color, state.isTerminal ? 1 : 0, state.order);
  }

  // Create default types
  const defaultTypes = [
    { id: 'feature', name: 'Feature', order: 0 },
    { id: 'bug', name: 'Bug', order: 1 },
    { id: 'chore', name: 'Chore', order: 2 },
  ];

  for (const type of defaultTypes) {
    db.prepare(
      `
      INSERT INTO project_types (id, project_id, name, icon, sort_order)
      VALUES (?, ?, ?, NULL, ?)
    `
    ).run(type.id, id, type.name, type.order);
  }

  console.log(`\nCreated project "${name}" with slug "${slug}"`);
  console.log(`ID: ${id}`);
}

// Show a project
function showProject(db, slugPrefix) {
  if (!slugPrefix) {
    console.error('Usage: project show <slugPrefix>');
    process.exit(1);
  }

  const project = db
    .prepare(
      `
    SELECT * FROM projects
    WHERE slug_prefix = ? AND deleted = 0
  `
    )
    .get(slugPrefix.toLowerCase());

  if (!project) {
    console.error(`Error: Project "${slugPrefix}" not found`);
    process.exit(1);
  }

  const states = db
    .prepare('SELECT * FROM project_states WHERE project_id = ? ORDER BY sort_order')
    .all(project.id);
  const types = db
    .prepare('SELECT * FROM project_types WHERE project_id = ? ORDER BY sort_order')
    .all(project.id);
  const taskCount = db
    .prepare('SELECT COUNT(*) as count FROM tasks WHERE project_id = ?')
    .get(project.id);

  console.log('\nProject Details:');
  console.log('─'.repeat(80));
  console.log(`Name:     ${project.name}`);
  console.log(`Slug:     ${project.slug_prefix}`);
  console.log(`ID:       ${project.id}`);
  console.log(`SD ID:    ${project.sd_id}`);
  console.log(`Tasks:    ${taskCount.count}`);
  console.log(`Created:  ${formatDate(project.created)}`);
  console.log(`Modified: ${formatDate(project.modified)}`);

  console.log('\nStates:');
  for (const state of states) {
    const terminal = state.is_terminal ? ' [TERMINAL]' : '';
    console.log(`  ${state.name} (${state.id})${terminal} - ${state.color}`);
  }

  console.log('\nTypes:');
  for (const type of types) {
    console.log(`  ${type.name} (${type.id})`);
  }
}

// List tasks
function listTasks(db, flags) {
  let sql = `
    SELECT t.*, n.title, n.deleted as note_deleted,
      p.slug_prefix, ps.name as state_name, ps.is_terminal,
      pt.name as type_name
    FROM tasks t
    JOIN notes n ON t.note_id = n.id
    JOIN projects p ON t.project_id = p.id
    JOIN project_states ps ON t.state_id = ps.id AND t.project_id = ps.project_id
    LEFT JOIN project_types pt ON t.type_id = pt.id AND t.project_id = pt.project_id
    WHERE n.deleted = 0
  `;
  const params = [];

  if (flags.project) {
    sql += ` AND p.slug_prefix = ?`;
    params.push(flags.project.toLowerCase());
  }

  sql += ' ORDER BY t.priority DESC, t.modified DESC';

  if (flags.limit) {
    sql += ' LIMIT ?';
    params.push(parseInt(flags.limit, 10));
  } else {
    sql += ' LIMIT 50';
  }

  const tasks = db.prepare(sql).all(...params);

  if (tasks.length === 0) {
    console.log('\nNo tasks found.');
    return;
  }

  console.log('\nTasks:');
  console.log('─'.repeat(80));
  for (const task of tasks) {
    const terminal = task.is_terminal ? ' [DONE]' : '';
    const typeStr = task.type_name ? ` [${task.type_name}]` : '';
    const slugShort = `${task.slug_prefix}-${encodeId(task.note_id).substring(0, 3)}`;
    console.log(`${slugShort}: ${task.title}${typeStr}${terminal}`);
    console.log(`  State: ${task.state_name} | Priority: ${task.priority}`);
    console.log(`  Modified: ${formatDate(task.modified)}`);
    console.log('');
  }
}

// Create a task
function createTask(db, title, flags) {
  if (!title || !flags.project) {
    console.error('Usage: task create <title> --project <slug>');
    process.exit(1);
  }

  const project = db
    .prepare('SELECT * FROM projects WHERE slug_prefix = ? AND deleted = 0')
    .get(flags.project.toLowerCase());

  if (!project) {
    console.error(`Error: Project "${flags.project}" not found`);
    process.exit(1);
  }

  // Get initial state
  const initialState = db
    .prepare(
      'SELECT id FROM project_states WHERE project_id = ? AND is_terminal = 0 ORDER BY sort_order LIMIT 1'
    )
    .get(project.id);

  if (!initialState) {
    console.error('Error: No initial state found for project');
    process.exit(1);
  }

  const noteId = crypto.randomUUID();
  const now = Date.now();
  const priority = flags.priority ? parseInt(flags.priority, 10) : 3;

  // Create note
  db.prepare(
    `
    INSERT INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_preview, content_text)
    VALUES (?, ?, ?, ?, ?, ?, 0, 0, '', '')
  `
  ).run(noteId, title, project.sd_id, project.default_folder_id, now, now);

  // Create task
  db.prepare(
    `
    INSERT INTO tasks (note_id, project_id, state_id, priority, type_id, color, parent_task_id, created, modified)
    VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?)
  `
  ).run(noteId, project.id, initialState.id, priority, flags.type || null, now, now);

  // Add to FTS
  db.prepare('INSERT INTO tasks_fts(note_id, title, content) VALUES (?, ?, ?)').run(
    noteId,
    title,
    ''
  );

  const slugShort = `${project.slug_prefix}-${encodeId(noteId).substring(0, 3)}`;
  console.log(`\nCreated task: ${slugShort}`);
  console.log(`Title: ${title}`);
  console.log(`ID: ${noteId}`);
}

// Show a task
function showTask(db, slug) {
  if (!slug) {
    console.error('Usage: task show <slug>');
    console.error('Example: task show myproj-abc');
    process.exit(1);
  }

  // Parse slug
  const match = slug.match(/^([a-z0-9_]+)-([a-zA-Z0-9_-]+)$/);
  if (!match) {
    console.error('Error: Invalid slug format. Expected: project-id (e.g., myproj-abc)');
    process.exit(1);
  }

  const [, projectSlug, partialId] = match;

  // Find project
  const project = db
    .prepare('SELECT id FROM projects WHERE slug_prefix = ? AND deleted = 0')
    .get(projectSlug);

  if (!project) {
    console.error(`Error: Project "${projectSlug}" not found`);
    process.exit(1);
  }

  // Find matching tasks
  const tasks = db
    .prepare(
      `
    SELECT t.*, n.title, p.slug_prefix, ps.name as state_name, ps.color as state_color,
      pt.name as type_name
    FROM tasks t
    JOIN notes n ON t.note_id = n.id
    JOIN projects p ON t.project_id = p.id
    JOIN project_states ps ON t.state_id = ps.id AND t.project_id = ps.project_id
    LEFT JOIN project_types pt ON t.type_id = pt.id AND t.project_id = pt.project_id
    WHERE t.project_id = ? AND n.deleted = 0
  `
    )
    .all(project.id);

  // Filter by partial ID
  const matches = tasks.filter((t) => encodeId(t.note_id).startsWith(partialId));

  if (matches.length === 0) {
    console.error(`Error: No task found matching "${slug}"`);
    process.exit(1);
  }

  if (matches.length > 1) {
    console.log('Ambiguous slug. Matching tasks:');
    for (const task of matches) {
      const encoded = encodeId(task.note_id);
      console.log(`  ${task.slug_prefix}-${encoded.substring(0, 6)}: ${task.title}`);
    }
    process.exit(1);
  }

  const task = matches[0];
  const encoded = encodeId(task.note_id);

  console.log('\nTask Details:');
  console.log('─'.repeat(80));
  console.log(`Slug:     ${task.slug_prefix}-${encoded.substring(0, 3)}:${encoded.substring(3)}`);
  console.log(`Title:    ${task.title}`);
  console.log(`ID:       ${task.note_id}`);
  console.log(`State:    ${task.state_name}`);
  console.log(`Priority: ${task.priority}`);
  if (task.type_name) console.log(`Type:     ${task.type_name}`);
  if (task.color) console.log(`Color:    ${task.color}`);
  console.log(`Created:  ${formatDate(task.created)}`);
  console.log(`Modified: ${formatDate(task.modified)}`);

  // Show blockers
  const blockers = db
    .prepare(
      `
    SELECT t.note_id, n.title, p.slug_prefix, ps.is_terminal
    FROM task_relationships tr
    JOIN tasks t ON tr.related_task_id = t.note_id
    JOIN notes n ON t.note_id = n.id
    JOIN projects p ON t.project_id = p.id
    JOIN project_states ps ON t.state_id = ps.id AND t.project_id = ps.project_id
    WHERE tr.task_id = ? AND tr.relationship_type = 'blocks'
  `
    )
    .all(task.note_id);

  if (blockers.length > 0) {
    console.log('\nBlocked by:');
    for (const b of blockers) {
      const done = b.is_terminal ? ' [DONE]' : '';
      const bSlug = `${b.slug_prefix}-${encodeId(b.note_id).substring(0, 3)}`;
      console.log(`  ${bSlug}: ${b.title}${done}`);
    }
  }

  // Show children
  const children = db
    .prepare(
      `
    SELECT t.note_id, n.title, p.slug_prefix, ps.name as state_name
    FROM tasks t
    JOIN notes n ON t.note_id = n.id
    JOIN projects p ON t.project_id = p.id
    JOIN project_states ps ON t.state_id = ps.id AND t.project_id = ps.project_id
    WHERE t.parent_task_id = ? AND n.deleted = 0
  `
    )
    .all(task.note_id);

  if (children.length > 0) {
    console.log('\nChild tasks:');
    for (const c of children) {
      const cSlug = `${c.slug_prefix}-${encodeId(c.note_id).substring(0, 3)}`;
      console.log(`  ${cSlug}: ${c.title} [${c.state_name}]`);
    }
  }
}

// List ready tasks
function readyTasks(db, flags) {
  let sql = `
    SELECT t.*, n.title, p.slug_prefix, ps.name as state_name, pt.name as type_name
    FROM tasks t
    JOIN notes n ON t.note_id = n.id
    JOIN projects p ON t.project_id = p.id
    JOIN project_states ps ON t.state_id = ps.id AND t.project_id = ps.project_id
    LEFT JOIN project_types pt ON t.type_id = pt.id AND t.project_id = pt.project_id
    WHERE n.deleted = 0
    AND ps.is_terminal = 0
    AND NOT EXISTS (
      SELECT 1 FROM task_relationships tr
      JOIN tasks bt ON tr.related_task_id = bt.note_id
      JOIN project_states bps ON bt.state_id = bps.id AND bt.project_id = bps.project_id
      WHERE tr.task_id = t.note_id
      AND tr.relationship_type = 'blocks'
      AND bps.is_terminal = 0
    )
  `;
  const params = [];

  if (flags.project) {
    sql += ` AND p.slug_prefix = ?`;
    params.push(flags.project.toLowerCase());
  }

  sql += ' ORDER BY t.priority DESC, t.modified DESC';

  const tasks = db.prepare(sql).all(...params);

  if (tasks.length === 0) {
    console.log('\nNo ready tasks found.');
    return;
  }

  console.log('\nReady Tasks:');
  console.log('─'.repeat(80));
  for (const task of tasks) {
    const typeStr = task.type_name ? ` [${task.type_name}]` : '';
    const slugShort = `${task.slug_prefix}-${encodeId(task.note_id).substring(0, 3)}`;
    console.log(`${slugShort}: ${task.title}${typeStr}`);
    console.log(`  State: ${task.state_name} | Priority: ${task.priority}`);
    console.log('');
  }
}

// Encode UUID to base64url (simplified for display)
function encodeId(uuid) {
  // Remove hyphens and convert to base64url-like string
  const hex = uuid.replace(/-/g, '');
  const bytes = Buffer.from(hex, 'hex');
  return bytes.toString('base64url');
}

// Print usage
function printUsage() {
  console.log(`
Task Debug CLI

Usage:
  node tools/task-debug.js <command> <subcommand> [args] [flags]

Commands:
  project list                    List all projects
  project create <name> <slug>    Create a new project
  project show <slug>             Show project details

  task list [--project <slug>]    List tasks
  task create <title> --project <slug> [--priority N] [--type TYPE]
                                  Create a new task
  task show <slug>                Show task details
  task ready [--project <slug>]   List ready tasks (no blockers)

Environment:
  NC_DB_PATH                      Override database path

Current database: ${dbPath}
  `);
}

// Main
function main() {
  const args = process.argv.slice(2);
  const command = args[0];
  const subcommand = args[1];
  const positionalArgs = getPositionalArgs(args.slice(2));
  const flags = parseFlags(args.slice(2));

  if (!command) {
    printUsage();
    process.exit(0);
  }

  let db;
  try {
    db = new Database(dbPath);
  } catch (error) {
    console.error('Error opening database:', error.message);
    console.error('Path:', dbPath);
    process.exit(1);
  }

  try {
    switch (`${command} ${subcommand}`) {
      case 'project list':
        listProjects(db);
        break;
      case 'project create':
        createProject(db, positionalArgs[0], positionalArgs[1]);
        break;
      case 'project show':
        showProject(db, positionalArgs[0]);
        break;
      case 'task list':
        listTasks(db, flags);
        break;
      case 'task create':
        createTask(db, positionalArgs[0], flags);
        break;
      case 'task show':
        showTask(db, positionalArgs[0]);
        break;
      case 'task ready':
        readyTasks(db, flags);
        break;
      default:
        printUsage();
    }
  } catch (error) {
    if (error.code === 'SQLITE_ERROR' && error.message.includes('no such table')) {
      console.error('\nError: Task system tables not found in database.');
      console.error('The task tracking system schema has not been applied yet.');
      console.error('\nThis tool will work after Phase 3 (IPC Handlers) is completed.');
      process.exit(1);
    }
    throw error;
  } finally {
    db.close();
  }
}

main();
