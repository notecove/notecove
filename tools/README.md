# NoteCove Development Tools

Command-line utilities for managing NoteCove during development.

## Storage Directory (SD) Management

Before the Settings UI is implemented, use these scripts to manage Storage Directories.

### Prerequisites

```bash
cd /Users/drew/devel/nc2
pnpm install  # Installs better-sqlite3
chmod +x tools/*.js  # Make scripts executable
```

### Scripts

#### List SDs

```bash
./tools/sd-list.js
```

Shows all configured Storage Directories with their status.

#### Create SD

```bash
./tools/sd-create.js "Name" "/path/to/directory"

# Examples:
./tools/sd-create.js "Work" "/Users/drew/Dropbox/NoteCove-Work"
./tools/sd-create.js "Personal" "/Users/drew/Documents/NoteCove-Personal"
```

Creates a new SD. The first SD is automatically set as active.

#### Activate SD

```bash
./tools/sd-activate.js <sd-id>

# Example:
./tools/sd-activate.js "default"
```

Sets the specified SD as active. Only one SD can be active at a time.

### Environment Variables

- `NC_DB_PATH` - Override the default database path
  ```bash
  NC_DB_PATH=/tmp/notecove-test.db ./tools/sd-list.js
  ```

### Database Locations

- **macOS**: `~/Library/Application Support/Electron/notecove.db`
- **Linux**: `~/.config/Electron/notecove.db`
- **Windows**: `%APPDATA%\Electron\notecove.db`
- **Test mode**: Uses `TEST_STORAGE_DIR` environment variable

### Notes

- **Restart required**: After modifying SDs, restart the app for changes to take effect
- **Path validation**: The app doesn't validate paths yet - ensure directories exist
- **Unique constraints**: SD names and paths must be unique
- **Active SD**: Only one SD can be active; the UI will use this SD for operations

## Task System Debugging

After the task tracking system is integrated, use the debug CLI for manual testing.

### Task Debug CLI

```bash
# List all projects
node tools/task-debug.cjs project list

# Create a project
node tools/task-debug.cjs project create "My Project" myproj

# Show project details
node tools/task-debug.cjs project show myproj

# List tasks (optionally filtered by project)
node tools/task-debug.cjs task list --project myproj

# Create a task
node tools/task-debug.cjs task create "Implement feature" --project myproj --priority 5

# Show task details
node tools/task-debug.cjs task show myproj-abc

# List ready tasks (no uncompleted blockers)
node tools/task-debug.cjs task ready --project myproj
```

**Note**: This tool requires the task system schema to be applied. It will show an error
message until Phase 3 (IPC Handlers) is completed
