---
title: 'Remote CLI Access'
order: 13
---

`notecove serve` projects your local Notecove profile to a remote machine over SSH, so the NoteCove CLI on the remote works exactly as if the desktop app were running there.

## How It Works

The command establishes an SSH Unix socket forward (`-R`) from the remote machine to your local desktop app, then writes a fake instance registry entry on the remote. The remote CLI discovers this entry through its normal lookup path and connects — completely unaware the socket is forwarded.

When you stop the tunnel (Ctrl+C), the registry entry is cleaned up automatically. The remote CLI immediately stops seeing the instance.

## When to Use This

- You're SSH'd into a server and want to use `notecove` commands there
- You're running an AI assistant (Claude Code, etc.) on a remote machine and want it to have NoteCove access
- You want to use the CLI from a Docker container or VM

## Step-by-Step Walkthrough

### Prerequisites

- NoteCove desktop app running locally
- `notecove` CLI installed on the remote machine
- SSH access to the remote (key-based auth recommended)

### Step 1 — Start the tunnel

Run this on your **local machine**:

```bash
notecove serve --ssh user@remotehost
```

NoteCove will:

1. Connect to the remote and detect its platform
2. Create the necessary directories on the remote
3. Establish the SSH socket forward
4. Print the `notecove init` command to run on the remote

```
Detecting remote platform...

Connecting to user@remotehost (Linux)...
✓ Tunnel active

Profile "my-profile" is now available on user@remotehost.

Next — run this on the remote to finish setup:
  notecove init --profile abc123 --project MYPROJ
  (Approve the request in the local NoteCove desktop app)

Press Ctrl+C to stop the tunnel.
```

### Step 2 — Initialize access on the remote

In a separate terminal, SSH into the remote and run the `init` command printed in Step 1:

```bash
notecove init --profile abc123 --project MYPROJ
```

An approval dialog will appear in your **local NoteCove desktop app**. Approve it, and a `.notecove` config file is written in the current directory on the remote.

### Step 3 — Use the CLI

The remote CLI is now fully connected. Use it normally:

```bash
notecove task list
notecove note search "design decisions"
notecove task create "Fix the deploy script"
```

All commands go through the forwarded socket to your local desktop app.

### Step 4 — Stop the tunnel

Press **Ctrl+C** in the terminal running `notecove serve`. The tunnel closes and the remote registry entry is removed.

## Extra SSH Options

Use `--ssh-opts` to pass additional options to SSH:

```bash
# Custom key and port
notecove serve --ssh user@remotehost --ssh-opts "-i ~/.ssh/mykey -p 2222"

# Disable host key checking (useful for ephemeral hosts like Docker containers)
notecove serve --ssh user@remotehost --ssh-opts "-o StrictHostKeyChecking=no"
```

## Print-Only Mode

Running `notecove serve` without `--ssh` prints the manual commands instead of automating them — useful if you need to set up the tunnel in a non-standard way:

```bash
notecove serve
```

Output includes the SSH socket-forward command and registry-write commands for both Linux and macOS remotes, plus the `notecove init` command to run afterward.

## Command Reference

```
notecove serve [--ssh <user@host>] [--ssh-opts <opts>]
```

| Flag                | Description                                            |
| ------------------- | ------------------------------------------------------ |
| `--ssh <user@host>` | Remote host to connect to (enables automated SSH mode) |
| `--ssh-opts <opts>` | Extra SSH options passed through to the `ssh` command  |

## Requirements

- NoteCove desktop app running locally
- `notecove` CLI installed on the remote machine
- SSH access to the remote machine
- OpenSSH 6.7 or later (Unix socket forwarding support)

## Related Documentation

- [Command Line Interface (CLI)](/docs/features/cli) — full CLI reference
- [Profiles](/docs/features/profiles) — managing multiple profiles
