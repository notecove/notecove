---
title: 'Using NoteCove with Claude Desktop'
description: 'Step-by-step guide to connecting NoteCove to Claude Desktop so the AI can read and manage your notes and tasks.'
order: 20
---

Claude Desktop can interact directly with your NoteCove notes and tasks through a Claude Desktop Extension. Once set up, Claude can search your notes, create tasks, list folders, and more — all without copy-pasting.

## Prerequisites

- NoteCove desktop app installed and running
- Claude Desktop installed
- Node.js 18 or later (check: `node --version`)

## Step 1: Install the CLI

The `notecove` command ships inside the desktop app. Install it into your shell from the app menu:

**Tools → CLI → Install CLI...**

Select your shell (bash, zsh, fish) and click Install. Then open a new terminal window and verify:

```bash
notecove --version
```

You should see the version number matching your NoteCove desktop app.

## Step 2: Find your profile ID

Claude Desktop runs your extension from a non-project directory, so you'll set up a global config that's always found. First, find your profile ID:

```bash
notecove profiles
```

You'll see something like:

```
Available profiles:

  cqgvdjjwtfh3k1fpr14yjm70ja
    Name: My Profile
    Version: 0.3.9
```

The long string (`cqgvdjjwtfh3k1fpr14yjm70ja`) is your profile ID.

## Step 3: Authenticate globally

Run `init` with `--global` to write the config to `~/.config/notecove/` — a location the extension always checks regardless of working directory:

```bash
notecove init --global \
  --profile <your-profile-id> \
  --tasks-project <your-project-slug> \
  --notes
```

For example:

```bash
notecove init --global \
  --profile cqgvdjjwtfh3k1fpr14yjm70ja \
  --tasks-project NOTE \
  --notes
```

NoteCove will show an approval dialog in the desktop app — approve it to grant access.

### What access to grant

| Flag                   | Grants                                              |
| ---------------------- | --------------------------------------------------- |
| `--tasks-project NOTE` | Read/write tasks in the NOTE project                |
| `--all-tasks`          | Read/write tasks in all projects                    |
| `--notes`              | Read/write notes (scoped to your project's storage) |
| `--all-notes`          | Read/write all notes across all storage directories |

You can always re-run `init --global` to change your scope later.

## Step 4: Verify it works

Run a quick smoke test to confirm the config is found and the connection is live:

```bash
notecove folder list
```

You should see your folders listed. If you get a "no config found" error, check that NoteCove is running and re-run the `init` step.

## Step 5: Build the extension bundle

Generate the Claude Desktop Extension file:

```bash
notecove mcp --package
```

This creates `notecove-mcp.mcpb` in the current directory.

## Step 6: Install in Claude Desktop

Double-click `notecove-mcp.mcpb`. Claude Desktop will prompt you to install the NoteCove extension. Click Install.

Restart Claude Desktop.

## Step 7: Give it a whirl

Open a new conversation in Claude Desktop. Try asking:

> "List my folders in NoteCove"

> "What tasks are in progress in my NOTE project?"

> "Create a task called 'Review PR' in the NOTE project"

Claude will use the `notecove` tool to run commands on your behalf and show you the results.

## Troubleshooting

**"No .notecove file found"** — NoteCove must be running when you run `init`. Start the app and try again.

**"Cannot find node"** — The extension uses a self-discovering node finder (checks nvm, fnm, Homebrew, system paths). If yours is in an unusual location, set `NOTECOVE_BIN` to the full path of your `notecove` script in your shell profile, then reinstall the extension.

**Extension not connecting** — Try removing and reinstalling the `.mcpb`. You can build a fresh one any time with `notecove mcp --package`.

**Using a custom config file location** — The extension settings in Claude Desktop include an optional **NoteCove config path** field. Enter the full path to your `.notecove` file (e.g. `/Users/you/work/.notecove`) if you want the extension to use a config other than the global default (`~/.config/notecove/.notecove`). Leave it blank to use the default. **Use a full absolute path** — `~` is not expanded here, so `/Users/you/work/.notecove` works but `~/work/.notecove` does not.

## Keeping it up to date

When you upgrade NoteCove, rebuild and reinstall the extension:

```bash
notecove mcp --package
# then double-click notecove-mcp.mcpb to reinstall
```

Your auth config (`~/.config/notecove/.notecove`) stays in place — you don't need to re-authenticate.

## Other use cases

The same CLI and auth model works in other contexts:

- **Claude Code**: `notecove mcp --print-config` prints the JSON snippet to add to your Claude Code MCP config
- **Remote access**: Run `notecove serve --ssh user@host` to project your local profile to a remote machine, then use the CLI there as if NoteCove were running locally — see [Remote CLI Access](/docs/features/remote-cli-access)
- **Scripting & automation**: Use `--json` output with jq for shell pipelines, cron jobs, or any custom tooling
