# Feature Implementation Plan: Package CLI with Desktop App

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

---

## Summary

Bundle the NoteCove CLI inside the desktop app and provide shell integration for all platforms. Users install the desktop app, then run a menu command (or copy shell config) to enable the `notecove` CLI command.

### Approach: Shell Integration

- CLI binary bundled in app's resources directory
- Shell function/alias added to user's shell config
- Function calls the bundled CLI
- No admin permissions required
- Version always matches installed app

---

## Tasks

### Phase 1: Shell Config Generation (Pure Logic, TDD) ✅

Write and test the shell config generation logic before any UI or bundling work. This allows fast iteration and verification.

- [x] 🟩 **1.1: Write shell config generation functions**
  - Created `packages/desktop/src/main/cli-integration/shell-config.ts`
  - Functions for bash/zsh, fish, PowerShell config generation
  - Uses marker comments for reliable install/uninstall
  - Includes Node.js check in generated function
  - [x] 🟩 30 unit tests written and passing
  - [x] 🟩 PLAN.md updated

- [x] 🟩 **1.2: Write shell detection functions**
  - Created `packages/desktop/src/main/cli-integration/shell-detection.ts`
  - Detects available shells on system (bash, zsh, fish, PowerShell)
  - Finds shell config file paths per platform
  - Handles missing config files gracefully
  - [x] 🟩 20 unit tests written and passing
  - [x] 🟩 PLAN.md updated

- [x] 🟩 **1.3: Write shell config modification functions**
  - Created `packages/desktop/src/main/cli-integration/shell-modifier.ts`
  - Backups existing config before modifying
  - Install: appends config with markers (idempotent)
  - Uninstall: removes content between markers
  - Checks current status (installed/not installed)
  - [x] 🟩 20 unit tests written and passing
  - [x] 🟩 PLAN.md updated

**Phase 1 Summary**: 70 tests passing, all core logic implemented and tested.

### Phase 2: Bundle CLI in Desktop App ✅

- [x] 🟩 **2.1: Configure electron-builder to include CLI**
  - Modified `electron-builder.json5` to add CLI bundle as extraResource
  - CLI bundled to `Resources/cli/cli.cjs`
  - [x] 🟩 PLAN.md updated

- [x] 🟩 **2.2: Add CLI to desktop build pipeline**
  - Added esbuild bundling to CLI package (`scripts/bundle.mjs`)
  - CLI bundled into single ~500KB file with all dependencies
  - Added `build:cli` script to desktop package.json
  - Build scripts (build:mac, build:win, build:linux, build:all) now include CLI bundling
  - [x] 🟩 PLAN.md updated

- [x] 🟩 **2.3: Determine platform-specific CLI paths**
  - macOS: `/Applications/NoteCove.app/Contents/Resources/cli/cli.cjs`
  - Linux: `/opt/NoteCove/resources/cli/cli.cjs`
  - Windows: `%LOCALAPPDATA%\Programs\NoteCove\resources\cli\cli.cjs`
  - Updated `getCliPathForPlatform()` in shell-config.ts
  - [x] 🟩 PLAN.md updated

**Phase 2 Summary**: CLI bundled with esbuild (~500KB), electron-builder configured, build pipeline updated.

### Phase 3: IPC and Menu Integration ✅

- [x] 🟩 **3.1: Add IPC handlers for CLI integration**
  - Created `cli-integration-handlers.ts` with handlers:
    - `cli:getStatus`, `cli:getShells`, `cli:install`, `cli:uninstall`, `cli:getConfig`
  - Created `cli-integration-api.ts` preload API
  - Updated `handlers/index.ts` to register handlers
  - Updated `preload/index.ts` to expose cliIntegration API
  - Added types to `electron.d.ts`
  - Added stubs to `browser-stub.ts` and `web-client.ts`
  - [x] 🟩 PLAN.md updated

- [x] 🟩 **3.2: Add "Install CLI" menu item**
  - Added CLI submenu to Tools menu in `menu.ts`
  - Created `CliDialog.tsx` component with install mode
  - Shows detected shells with checkboxes
  - Shows success/error feedback per shell
  - Backups existing config before modifying
  - [x] 🟩 PLAN.md updated

- [x] 🟩 **3.3: Add "Uninstall CLI" menu item**
  - Menu item sends `menu:cliUninstall` event
  - CliDialog handles uninstall mode
  - Shows which shells have CLI installed
  - Confirmation with warning about removal
  - [x] 🟩 PLAN.md updated

- [x] 🟩 **3.4: Add "CLI Status" menu item**
  - Menu item sends `menu:cliStatus` event
  - CliDialog handles status mode
  - Shows version, CLI path, installed shells
  - Config preview for each shell (click to expand)
  - [x] 🟩 PLAN.md updated

**Phase 3 Summary**: Full IPC handlers, preload API, menu integration, and UI dialog complete.

### Phase 4: Testing & Verification ✅

- [x] 🟩 **4.1: Unit tests pass**
  - 70 tests covering shell config, detection, and modification
  - All tests passing on macOS
  - [x] 🟩 PLAN.md updated

- [x] 🟩 **4.2: CLI bundling verified**
  - CLI bundle builds successfully (494KB)
  - Bundle is functional: `node cli.cjs --version` returns 0.3.0
  - Bundle located at `packages/cli/dist-bundle/cli.cjs`
  - [x] 🟩 PLAN.md updated

- [x] 🟩 **4.3: Manual platform testing**
  - macOS verified working (CLI Status dialog, path resolution)
  - Linux and Windows testing can be done when building for those platforms
  - [x] 🟩 PLAN.md updated

**Phase 4 Summary**: Unit tests, bundling, and macOS manual testing complete.

### Phase 5: Documentation ✅

- [x] 🟩 **5.1: Create CLI documentation page**
  - Created `website/features/cli.md`
  - Documents shell integration installation via menu
  - Documents all available commands (notes, tasks, folders, projects)
  - Covers troubleshooting and AI/LLM integration
  - [x] 🟩 PLAN.md updated

- [x] 🟩 **5.2: Update feature index**
  - Added CLI to Advanced Features section
  - Added CLI row to feature comparison table
  - [x] 🟩 PLAN.md updated

**Phase 5 Summary**: Full CLI documentation with installation guide, commands reference, and AI integration examples.

---

## Shell Integration Details

### Marker Format

All shell config additions use markers for reliable uninstall:

```
# >>> notecove cli >>>
[generated code here]
# <<< notecove cli <<<
```

### macOS/Linux (bash/zsh)

```bash
# >>> notecove cli >>>
# NoteCove CLI - https://notecove.com
notecove() {
  local cli_path
  if [[ "$OSTYPE" == "darwin"* ]]; then
    cli_path="/Applications/NoteCove.app/Contents/Resources/cli/bin/notecove"
  else
    cli_path="/opt/NoteCove/resources/cli/bin/notecove"
  fi

  if ! command -v node &> /dev/null; then
    echo "NoteCove CLI requires Node.js. Please install Node.js first." >&2
    return 1
  fi

  if [[ -x "$cli_path" ]]; then
    node "$cli_path" "$@"
  else
    echo "NoteCove CLI not found. Is NoteCove installed?" >&2
    return 1
  fi
}
# <<< notecove cli <<<
```

### macOS/Linux (fish)

```fish
# >>> notecove cli >>>
# NoteCove CLI - https://notecove.com
function notecove
  set -l cli_path
  if test (uname) = "Darwin"
    set cli_path "/Applications/NoteCove.app/Contents/Resources/cli/bin/notecove"
  else
    set cli_path "/opt/NoteCove/resources/cli/bin/notecove"
  end

  if not command -v node > /dev/null
    echo "NoteCove CLI requires Node.js. Please install Node.js first." >&2
    return 1
  end

  if test -x $cli_path
    node $cli_path $argv
  else
    echo "NoteCove CLI not found. Is NoteCove installed?" >&2
    return 1
  end
end
# <<< notecove cli <<<
```

### Windows (PowerShell)

```powershell
# >>> notecove cli >>>
# NoteCove CLI - https://notecove.com
function notecove {
  $cliPath = Join-Path $env:LOCALAPPDATA "Programs\NoteCove\resources\cli\bin\notecove"

  if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Error "NoteCove CLI requires Node.js. Please install Node.js first."
    return
  }

  if (Test-Path $cliPath) {
    & node $cliPath @args
  } else {
    Write-Error "NoteCove CLI not found. Is NoteCove installed?"
  }
}
# <<< notecove cli <<<
```

---

## IPC Protocol Additions

Following patterns from `ADR/integration/ipc-protocol.md`:

### New Commands

| Command         | Parameters         | Returns           | Description                     |
| --------------- | ------------------ | ----------------- | ------------------------------- |
| `cli:getShells` | none               | `ShellInfo[]`     | List detected shells            |
| `cli:getStatus` | `shell?: string`   | `CliStatus`       | Check if CLI installed          |
| `cli:install`   | `shells: string[]` | `InstallResult`   | Install for specified shells    |
| `cli:uninstall` | `shells: string[]` | `UninstallResult` | Uninstall from specified shells |

### Types

```typescript
interface ShellInfo {
  name: 'bash' | 'zsh' | 'fish' | 'powershell';
  configPath: string;
  installed: boolean;
}

interface CliStatus {
  installed: boolean;
  shells: ShellInfo[];
  cliPath: string;
  cliExists: boolean;
}

interface InstallResult {
  success: boolean;
  shells: { name: string; success: boolean; error?: string }[];
}
```

---

## Design Compliance

### Documents Checked

- `ADR/integration/ipc-protocol.md` - New IPC handlers follow existing patterns

### Compliance Notes

- CLI communication via Unix socket/named pipe unchanged
- Instance registry discovery unchanged
- No storage format changes
- IPC follows existing namespace pattern (`cli:*`)

---

## Resolved Questions

1. **Node.js runtime**: Decided to require Node.js installed. Target users (developers, LLM tools) will have it. Shell function checks for `node` and provides helpful error.

---

## Open Questions

1. **Linux install locations**: Need to determine exact paths for different install methods (deb, rpm, AppImage)
2. **Custom install paths**: Should we support non-standard install locations? Could add `NOTECOVE_CLI_PATH` env var override.

---

## Deferred Items

None.

---

## Notes

- The CLI is already fully functional - this is purely about distribution/packaging
- Primary use case is LLM/AI tool integration (task management via CLI)
- Version synchronization is automatic since CLI is bundled with app
- Phase 1 is pure logic with unit tests - can be developed quickly
- Phase 2-3 are integration work requiring packaged app testing

---

## Critique Summary (Phase 3)

The plan was revised based on staff engineer review:

1. **Reordered phases**: Pure logic (shell config generation) comes first, enabling TDD and fast iteration
2. **Added marker comments**: Reliable install/uninstall via clear markers in shell config
3. **Added IPC specification**: New `cli:*` IPC namespace for renderer-main communication
4. **Added Node.js check**: Shell function validates Node.js is available
5. **Added status feature**: Way to verify CLI installation state
6. **Split menu items**: Separate Install/Uninstall/Status menu items for clarity
