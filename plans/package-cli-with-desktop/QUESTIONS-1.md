# Phase 1: Analysis & Questions

## Current Architecture Summary

### CLI Package (`@notecove/cli`)

- **Location**: `packages/cli/`
- **Entry point**: `bin/notecove` (shebang script that imports `dist/index.js`)
- **Dependencies**: `commander`, `chalk`, `@notecove/shared`
- **Build output**: Pure JavaScript ES modules in `dist/`
- **Currently**: Private package, not published to npm

### Desktop Package (`@notecove/desktop`)

- **Packaging**: electron-builder
- **Current files included**: `dist-electron/`, `package.json`, `node_modules/`
- **Extra resources**: `resources/`, `dist-browser/`

### CLI-Desktop Communication

- Unix domain socket (macOS/Linux) or named pipe (Windows)
- Socket path discovered via instance registry (`~/Library/Application Support/Notecove/instances/`)
- HTTP-over-socket protocol with Fastify server in desktop main process
- CLI finds running desktop instances by scanning registry directory

### Key Insight

The CLI **requires a running desktop app** to function. It's not a standalone tool - it's a companion to the desktop app that provides command-line access to tasks/projects.

---

## Packaging Options to Consider

### Option A: Bundle CLI inside Desktop App Resources

- Include compiled CLI in `extraResources`
- Ship as part of the app bundle
- User runs `notecove` from terminal (symlinked or shell function pointing to bundled binary)
- **Pros**: Single distribution, version always matches desktop, works offline immediately
- **Cons**: PATH setup needed, larger app bundle, CLI updates require app update

### Option B: Separate npm Package

- Publish `@notecove/cli` to npm (public or private registry)
- Users install globally: `npm install -g @notecove/cli`
- **Pros**: Standard distribution, easy updates, smaller app size, familiar to developers
- **Cons**: Version sync issues, requires npm setup, two install steps

### Option C: Desktop App Installs CLI

- Desktop app has menu option "Install CLI"
- Creates symlink or copies CLI to `/usr/local/bin` (macOS/Linux) or adds to PATH (Windows)
- **Pros**: Single download, controlled install, good UX
- **Cons**: Needs admin permissions, platform-specific complexity, custom update mechanism

### Option D: "Shell Integration" (like VS Code)

- Desktop app provides a menu option to set up shell integration
- Adds shell function or alias that calls bundled CLI via the app
- Example: `notecove() { /Applications/NoteCove.app/Contents/Resources/cli/bin/notecove "$@" }`
- **Pros**: No PATH pollution, version always matches, no admin needed
- **Cons**: Shell-specific (bash, zsh, fish, etc.), manual setup per shell

---

## Questions for Clarification

### 1. Distribution Model

**Question**: Which distribution approach do you prefer?

| Option | Description                               |
| ------ | ----------------------------------------- |
| A      | Bundle in app resources, need shell setup |
| B      | Separate npm package                      |
| C      | App installs CLI to system PATH           |
| D      | Shell integration (function/alias)        |

Each has different tradeoffs for:

- User complexity (one vs two installs)
- Version synchronization (automatic vs manual)
- Admin permissions needed
- Update mechanism

D

### 2. Target User Persona

**Question**: Who is the primary user of the CLI?

Understanding this helps choose the right approach:

- **Power users/developers**: npm install is natural, version mismatch tolerance higher
- **General users**: Want simplicity, single download, no terminal setup beyond basics
- **Enterprise/teams**: May need internal npm registry, controlled deployments

Power users / developers as I'm seeing that LLMs using it as a tool is the primary use case

### 3. Platform Priority

**Question**: Which platforms need CLI support?

The CLI currently works on all platforms, but packaging complexity varies:

- **macOS**: All options work well
- **Linux**: All options work, package managers (apt, rpm) are another option
- **Windows**: Named pipes work, but shell integration is more complex (PowerShell vs cmd)

All

### 4. Immediate vs Future

**Question**: Is this for immediate implementation, or exploring what's possible?

If immediate:

- Which option should we implement first?
- Should we start with one platform?

If exploration:

- We could document multiple approaches in an ADR
- Defer implementation until user feedback

## Exploring -> to implementation ideally. Just trying to work it out and if it makes sense do it now.

## Relevant Design Documents

- None directly applicable (this is packaging/distribution, not storage/CRDT/IPC)
- The IPC protocol (`ADR/integration/ipc-protocol.md`) is tangentially relevant but already implemented

---

## Verification Strategy

This feature affects build/packaging, not runtime behavior. Testing strategies:

1. **Build verification**: Ensure CLI is correctly bundled/accessible
2. **Platform-specific testing**: Manual testing on macOS, Windows, Linux
3. **Version sync testing**: Verify CLI and desktop versions match when bundled
4. **Integration testing**: CLI can connect to desktop app from installed location

Most verification would be **manual or CI-based** (testing the packaged artifacts) rather than unit tests.

---

## Website Documentation Check

If we implement CLI packaging, we should:

- Add CLI documentation to `website/features/` (new feature)
- Document installation steps
- Add to feature list for desktop platform

**Question**: Should CLI be added as a documented feature? It might not warrant inclusion in the marketing feature list if it's primarily for developers/power users.

Yes -- and mention that it's aimed at power users and those integrating with AI (especially the task parts)
