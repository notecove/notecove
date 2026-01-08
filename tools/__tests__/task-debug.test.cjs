/**
 * Debug CLI Tests
 *
 * Tests the task-debug.cjs CLI tool against a test database.
 */

const { execSync } = require('child_process');
const { mkdtempSync, rmSync } = require('fs');
const { join } = require('path');
const { tmpdir } = require('os');
const Database = require('better-sqlite3');

describe('task-debug CLI', () => {
  let testDir;
  let dbPath;
  let db;

  // Helper to run CLI commands
  const runCli = (args) => {
    const cmd = `node ${join(__dirname, '..', 'task-debug.cjs')} ${args}`;
    try {
      return execSync(cmd, {
        env: { ...process.env, NC_DB_PATH: dbPath },
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (error) {
      // Return stderr for error cases
      return error.stderr || error.stdout || error.message;
    }
  };

  beforeEach(() => {
    // Create temp directory and database
    testDir = mkdtempSync(join(tmpdir(), 'task-debug-test-'));
    dbPath = join(testDir, 'test.db');
    db = new Database(dbPath);

    // Create minimal schema for testing
    db.exec(`
      -- Storage directories
      CREATE TABLE IF NOT EXISTS storage_dirs (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        path TEXT NOT NULL,
        uuid TEXT NOT NULL,
        created INTEGER NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 0
      );

      -- Folders
      CREATE TABLE IF NOT EXISTS folders (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        parent_id TEXT,
        sd_id TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        deleted INTEGER NOT NULL DEFAULT 0
      );

      -- Notes
      CREATE TABLE IF NOT EXISTS notes (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        sd_id TEXT NOT NULL,
        folder_id TEXT,
        created INTEGER NOT NULL,
        modified INTEGER NOT NULL,
        deleted INTEGER NOT NULL DEFAULT 0,
        pinned INTEGER NOT NULL DEFAULT 0,
        content_preview TEXT DEFAULT '',
        content_text TEXT DEFAULT ''
      );

      -- Projects
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        sd_id TEXT NOT NULL,
        name TEXT NOT NULL,
        slug_prefix TEXT NOT NULL,
        default_folder_id TEXT,
        deleted INTEGER NOT NULL DEFAULT 0,
        created INTEGER NOT NULL,
        modified INTEGER NOT NULL
      );

      -- Project states
      CREATE TABLE IF NOT EXISTS project_states (
        id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        name TEXT NOT NULL,
        color TEXT NOT NULL,
        is_terminal INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (project_id, id)
      );

      -- Project types
      CREATE TABLE IF NOT EXISTS project_types (
        id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        name TEXT NOT NULL,
        icon TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (project_id, id)
      );

      -- Tasks
      CREATE TABLE IF NOT EXISTS tasks (
        note_id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        state_id TEXT NOT NULL,
        priority INTEGER NOT NULL DEFAULT 3,
        type_id TEXT,
        color TEXT,
        parent_task_id TEXT,
        created INTEGER NOT NULL,
        modified INTEGER NOT NULL
      );

      -- Task relationships
      CREATE TABLE IF NOT EXISTS task_relationships (
        task_id TEXT NOT NULL,
        related_task_id TEXT NOT NULL,
        relationship_type TEXT NOT NULL,
        created INTEGER NOT NULL,
        PRIMARY KEY (task_id, related_task_id, relationship_type)
      );

      -- Tasks FTS
      CREATE VIRTUAL TABLE IF NOT EXISTS tasks_fts USING fts5(
        note_id UNINDEXED,
        title,
        content
      );
    `);

    // Create test storage directory
    db.prepare(`
      INSERT INTO storage_dirs (id, name, path, uuid, created, is_active)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run('sd-test', 'Test SD', '/test/path', 'sd-test-uuid', Date.now(), 1);

    // Create test folder
    db.prepare(`
      INSERT INTO folders (id, name, parent_id, sd_id, sort_order, deleted)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run('folder-test', 'Test Folder', null, 'sd-test', 0, 0);
  });

  afterEach(() => {
    db.close();
    rmSync(testDir, { recursive: true, force: true });
  });

  describe('help', () => {
    it('should show usage when no command provided', () => {
      const output = runCli('');
      expect(output).toContain('Task Debug CLI');
      expect(output).toContain('project list');
      expect(output).toContain('task create');
    });
  });

  describe('project list', () => {
    it('should show no projects message when empty', () => {
      const output = runCli('project list');
      expect(output).toContain('No projects found');
    });

    it('should list existing projects', () => {
      // Create a project directly in DB
      const now = Date.now();
      db.prepare(`
        INSERT INTO projects (id, sd_id, name, slug_prefix, deleted, created, modified)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run('proj-1', 'sd-test', 'My Project', 'myproj', 0, now, now);

      const output = runCli('project list');
      expect(output).toContain('Projects:');
      expect(output).toContain('myproj');
      expect(output).toContain('My Project');
    });

    it('should not list deleted projects', () => {
      const now = Date.now();
      db.prepare(`
        INSERT INTO projects (id, sd_id, name, slug_prefix, deleted, created, modified)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run('proj-1', 'sd-test', 'Deleted Project', 'deleted', 1, now, now);

      const output = runCli('project list');
      expect(output).toContain('No projects found');
    });
  });

  describe('project create', () => {
    it('should create a project with valid input', () => {
      const output = runCli('project create "Test Project" testproj');
      expect(output).toContain('Created project');
      expect(output).toContain('testproj');

      // Verify in database
      const project = db.prepare('SELECT * FROM projects WHERE slug_prefix = ?').get('testproj');
      expect(project).toBeDefined();
      expect(project.name).toBe('Test Project');
    });

    it('should create default states', () => {
      runCli('project create "Test Project" testproj');

      const project = db.prepare('SELECT id FROM projects WHERE slug_prefix = ?').get('testproj');
      const states = db.prepare('SELECT * FROM project_states WHERE project_id = ? ORDER BY sort_order').all(project.id);

      expect(states.length).toBeGreaterThanOrEqual(3);
      expect(states.map(s => s.name)).toContain('To Do');
      expect(states.map(s => s.name)).toContain('Doing');
      expect(states.map(s => s.name)).toContain('Done');
    });

    it('should create default types', () => {
      runCli('project create "Test Project" testproj');

      const project = db.prepare('SELECT id FROM projects WHERE slug_prefix = ?').get('testproj');
      const types = db.prepare('SELECT * FROM project_types WHERE project_id = ?').all(project.id);

      expect(types.length).toBeGreaterThanOrEqual(3);
      expect(types.map(t => t.name)).toContain('Feature');
      expect(types.map(t => t.name)).toContain('Bug');
      expect(types.map(t => t.name)).toContain('Chore');
    });

    it('should lowercase slug prefix', () => {
      runCli('project create "Test Project" TESTPROJ');

      const project = db.prepare('SELECT * FROM projects WHERE slug_prefix = ?').get('testproj');
      expect(project).toBeDefined();
    });

    it('should reject invalid slug prefix', () => {
      const output = runCli('project create "Test Project" invalid-slug');
      expect(output).toContain('Error');
      expect(output).toContain('lowercase');
    });

    it('should reject slug prefix that is too long', () => {
      const output = runCli('project create "Test Project" verylongprefix');
      expect(output).toContain('Error');
    });

    it('should reject duplicate slug prefix', () => {
      runCli('project create "First Project" testproj');
      const output = runCli('project create "Second Project" testproj');
      expect(output).toContain('Error');
      expect(output).toContain('already exists');
    });

    it('should show usage with missing arguments', () => {
      const output = runCli('project create');
      expect(output).toContain('Usage');
    });
  });

  describe('project show', () => {
    beforeEach(() => {
      runCli('project create "Test Project" testproj');
    });

    it('should show project details', () => {
      const output = runCli('project show testproj');
      expect(output).toContain('Project Details');
      expect(output).toContain('Test Project');
      expect(output).toContain('testproj');
      expect(output).toContain('States:');
      expect(output).toContain('Types:');
    });

    it('should be case insensitive for slug', () => {
      const output = runCli('project show TESTPROJ');
      expect(output).toContain('Test Project');
    });

    it('should show error for non-existent project', () => {
      const output = runCli('project show nonexistent');
      expect(output).toContain('Error');
      expect(output).toContain('not found');
    });
  });

  describe('task create', () => {
    beforeEach(() => {
      runCli('project create "Test Project" testproj');
    });

    it('should create a task', () => {
      const output = runCli('task create "My Task" --project testproj');
      expect(output).toContain('Created task');
      expect(output).toContain('My Task');

      // Verify in database
      const task = db.prepare(`
        SELECT t.*, n.title FROM tasks t
        JOIN notes n ON t.note_id = n.id
      `).get();
      expect(task).toBeDefined();
      expect(task.title).toBe('My Task');
    });

    it('should set default priority to 3', () => {
      runCli('task create "My Task" --project testproj');

      const task = db.prepare('SELECT priority FROM tasks').get();
      expect(task.priority).toBe(3);
    });

    it('should accept custom priority', () => {
      runCli('task create "High Priority" --project testproj --priority 5');

      const task = db.prepare('SELECT priority FROM tasks').get();
      expect(task.priority).toBe(5);
    });

    it('should set initial state to first non-terminal', () => {
      runCli('task create "My Task" --project testproj');

      const task = db.prepare(`
        SELECT t.state_id, ps.name as state_name, ps.is_terminal
        FROM tasks t
        JOIN project_states ps ON t.state_id = ps.id AND t.project_id = ps.project_id
      `).get();
      expect(task.is_terminal).toBe(0);
    });

    it('should add to FTS index', () => {
      runCli('task create "Searchable Task" --project testproj');

      const fts = db.prepare('SELECT * FROM tasks_fts WHERE title MATCH ?').get('Searchable');
      expect(fts).toBeDefined();
    });

    it('should show error for non-existent project', () => {
      const output = runCli('task create "My Task" --project nonexistent');
      expect(output).toContain('Error');
      expect(output).toContain('not found');
    });

    it('should show usage with missing arguments', () => {
      const output = runCli('task create');
      expect(output).toContain('Usage');
    });
  });

  describe('task list', () => {
    beforeEach(() => {
      runCli('project create "Test Project" testproj');
      runCli('task create "Task One" --project testproj');
      runCli('task create "Task Two" --project testproj --priority 5');
    });

    it('should list all tasks', () => {
      const output = runCli('task list');
      expect(output).toContain('Tasks:');
      expect(output).toContain('Task One');
      expect(output).toContain('Task Two');
    });

    it('should filter by project', () => {
      // Create another project with a task
      runCli('project create "Other Project" other');
      runCli('task create "Other Task" --project other');

      const output = runCli('task list --project testproj');
      expect(output).toContain('Task One');
      expect(output).toContain('Task Two');
      expect(output).not.toContain('Other Task');
    });

    it('should show priority', () => {
      const output = runCli('task list');
      expect(output).toContain('Priority: 5');
      expect(output).toContain('Priority: 3');
    });

    it('should show state', () => {
      const output = runCli('task list');
      expect(output).toContain('State:');
    });

    it('should show no tasks message when empty', () => {
      // Create new project with no tasks
      runCli('project create "Empty Project" empty');
      const output = runCli('task list --project empty');
      expect(output).toContain('No tasks found');
    });
  });

  describe('task show', () => {
    let taskSlug;

    beforeEach(() => {
      runCli('project create "Test Project" testproj');
      const output = runCli('task create "My Task" --project testproj');
      // Extract slug from output (format: testproj-xxx)
      const match = output.match(/testproj-([a-zA-Z0-9_-]+)/);
      taskSlug = match ? `testproj-${match[1]}` : null;
    });

    it('should show task details', () => {
      const output = runCli(`task show ${taskSlug}`);
      expect(output).toContain('Task Details');
      expect(output).toContain('My Task');
      expect(output).toContain('State:');
      expect(output).toContain('Priority:');
    });

    it('should show error for invalid slug format', () => {
      const output = runCli('task show invalidslug');
      expect(output).toContain('Error');
      expect(output).toContain('Invalid slug format');
    });

    it('should show error for non-existent task', () => {
      const output = runCli('task show testproj-zzz');
      expect(output).toContain('Error');
      expect(output).toContain('No task found');
    });

    it('should show error for non-existent project in slug', () => {
      const output = runCli('task show nonexistent-abc');
      expect(output).toContain('Error');
      expect(output).toContain('not found');
    });
  });

  describe('task ready', () => {
    beforeEach(() => {
      runCli('project create "Test Project" testproj');
    });

    it('should list ready tasks', () => {
      runCli('task create "Ready Task" --project testproj');
      const output = runCli('task ready');
      expect(output).toContain('Ready Tasks');
      expect(output).toContain('Ready Task');
    });

    it('should filter by project', () => {
      runCli('task create "Task A" --project testproj');
      runCli('project create "Other Project" other');
      runCli('task create "Task B" --project other');

      const output = runCli('task ready --project testproj');
      expect(output).toContain('Task A');
      expect(output).not.toContain('Task B');
    });

    it('should exclude terminal state tasks', () => {
      runCli('task create "My Task" --project testproj');

      // Get task and mark as done
      const task = db.prepare('SELECT note_id, project_id FROM tasks').get();
      const doneState = db.prepare(`
        SELECT id FROM project_states
        WHERE project_id = ? AND is_terminal = 1
      `).get(task.project_id);

      db.prepare('UPDATE tasks SET state_id = ? WHERE note_id = ?').run(doneState.id, task.note_id);

      const output = runCli('task ready');
      expect(output).toContain('No ready tasks found');
    });

    it('should exclude tasks with uncompleted blockers', () => {
      // Create two tasks
      runCli('task create "Blocked Task" --project testproj');
      runCli('task create "Blocker Task" --project testproj');

      const tasks = db.prepare(`
        SELECT t.note_id, n.title FROM tasks t
        JOIN notes n ON t.note_id = n.id
        ORDER BY t.created
      `).all();

      const blockedTask = tasks[0];
      const blockerTask = tasks[1];

      // Add blocking relationship
      db.prepare(`
        INSERT INTO task_relationships (task_id, related_task_id, relationship_type, created)
        VALUES (?, ?, 'blocks', ?)
      `).run(blockedTask.note_id, blockerTask.note_id, Date.now());

      const output = runCli('task ready');
      expect(output).toContain('Blocker Task');
      expect(output).not.toContain('Blocked Task');
    });

    it('should show no ready tasks message when empty', () => {
      const output = runCli('task ready --project testproj');
      expect(output).toContain('No ready tasks found');
    });
  });
});
