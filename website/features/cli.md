# Command Line Interface (CLI)

NoteCove includes a powerful command-line interface for power users, developers, and AI/LLM integrations.

## Overview

The NoteCove CLI is bundled with the desktop app and provides shell integration for quick access from your terminal. Primary use cases include:

- **Power users**: Quickly add notes, search, and manage tasks without leaving the terminal
- **AI/LLM integration**: Enable AI assistants like Claude Code to interact with your NoteCove data
- **Automation**: Script note creation and task management workflows

## Installation

The CLI is bundled with the NoteCove desktop app. To enable the `notecove` command in your terminal:

### Using the Desktop App

**Menu**: Tools > CLI > Install CLI...

This opens a dialog where you can:

1. See which shells are available (bash, zsh, fish, PowerShell)
2. Select which shells to install for
3. Preview the shell configuration that will be added
4. Install with one click

A backup of your shell config is created before any modifications.

### Manual Installation

If you prefer to add the CLI configuration manually, the desktop app can show you the exact code to add:

**Menu**: Tools > CLI > CLI Status...

Click on any shell to preview the configuration, then copy it to your shell config file.

### Verifying Installation

After installation, open a new terminal window and run:

```bash
notecove --version
```

You should see the version number matching your NoteCove desktop app.

## Available Commands

### Notes

**Create a new note**:

```bash
notecove note create "My Note Title"
notecove note create "Shopping List" --folder "Personal"
```

**List notes**:

```bash
notecove note list
notecove note list --folder "Work"
notecove note list --limit 10
```

**Search notes**:

```bash
notecove note search "project ideas"
```

**View a note**:

```bash
notecove note view <note-id>
```

### Tasks

**Create a task**:

```bash
notecove task create "Fix login bug" --project "Notecove"
notecove task create "Write documentation" --priority high
```

**List tasks**:

```bash
notecove task list
notecove task list --project "Notecove"
notecove task list --state "in-progress"
```

**Update task state**:

```bash
notecove task update <task-id> --state "done"
```

### Folders

**List folders**:

```bash
notecove folder list
```

**Create a folder**:

```bash
notecove folder create "New Folder"
notecove folder create "Subfolder" --parent "Parent Folder"
```

### Projects

**List projects**:

```bash
notecove project list
```

### Quick Add

**Add content quickly**:

```bash
notecove add "Quick thought to capture"
echo "Piped content" | notecove add
```

## Configuration

The CLI communicates with the running NoteCove desktop app. Ensure the desktop app is running when using CLI commands.

### Environment Variables

| Variable         | Description          |
| ---------------- | -------------------- |
| `NOTECOVE_DEBUG` | Enable debug logging |

## Shell Integration Details

### How It Works

The CLI installation adds a shell function that:

1. Checks if Node.js is available (required to run the CLI)
2. Locates the bundled CLI in the NoteCove app resources
3. Executes the CLI with your arguments

### Shell Config Locations

| Shell      | Config File                  |
| ---------- | ---------------------------- |
| Bash       | `~/.bashrc`                  |
| Zsh        | `~/.zshrc`                   |
| Fish       | `~/.config/fish/config.fish` |
| PowerShell | `$PROFILE`                   |

### Markers

The CLI configuration is wrapped in markers for safe uninstall:

```bash
# >>> notecove cli >>>
# NoteCove CLI configuration here
# <<< notecove cli <<<
```

## Uninstalling

**Menu**: Tools > CLI > Uninstall CLI...

Select which shells to remove the CLI from. A backup is created before removal.

## Troubleshooting

### "NoteCove CLI not found"

The desktop app may not be installed in the expected location:

- **macOS**: `/Applications/NoteCove.app`
- **Linux**: `/opt/NoteCove`
- **Windows**: `%LOCALAPPDATA%\Programs\NoteCove`

If you installed NoteCove elsewhere, the CLI won't find it automatically.

### "Node.js is required"

The CLI requires Node.js to run. Install Node.js from [nodejs.org](https://nodejs.org) (version 18 or later recommended).

### "Cannot connect to NoteCove"

The desktop app must be running for CLI commands to work. Start NoteCove and try again.

### Command Not Found

After installing, you may need to:

1. Open a new terminal window (to reload shell config)
2. Run `source ~/.bashrc` (or equivalent for your shell)

## AI/LLM Integration

The CLI is designed for integration with AI assistants. When using Claude Code or similar tools:

1. Install the CLI using the desktop app menu
2. The AI can use `notecove` commands to interact with your notes
3. Create notes, search content, manage tasks programmatically

### Example: Claude Code Integration

```bash
# Claude can create notes
notecove note create "Meeting Notes - $(date +%Y-%m-%d)"

# Search for context
notecove note search "project requirements"

# Create tasks from discussions
notecove task create "Follow up on API design" --project "Backend"
```

## Requirements

- NoteCove desktop app installed
- Node.js 18 or later
- Supported shell (bash, zsh, fish, or PowerShell)

## Related Documentation

- [Developer Tools](/features/developer-tools) - Debugging and inspection tools
- [Tasks & Projects](/features/tasks-projects) - Task management features
