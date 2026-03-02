# Questions - CLI Auth Settings Tab

## Relevant Design Documents

- `ADR/integration/ipc-protocol.md` — IPC patterns (existing CLI auth IPC channels already follow these)
- No other ADRs directly relevant; CLI auth storage is file-based (not CRDT/SQLite)

## Current State Summary

The infrastructure is **mostly already built**:

- **Storage**: `cli-auth-store.ts` — file-based JSON at `~/.config/notecove/cli-authorizations.json`
- **IPC handlers**: `cli-auth:list` (returns all auths) and `cli-auth:revoke` (deletes by cwd) already registered
- **Preload API**: `window.electronAPI.cliAuth.listAuthorizations()` and `.revokeAuthorization(cwd)` already exposed
- **Type defs**: `CLIAuthorization` type with `version`, `scope`, `cwd`, `sharedSecret`, `createdAt` already in renderer types

What's **missing** is purely the UI component — a settings tab that calls these existing APIs.

## Questions

1. **Scope display granularity**: Each CLI key has a `scope` with `projects` (all vs allowlist of slugs) and `storage` (none / sd-scoped / folder-scoped / all). Should the settings tab show the full scope details, or just a summary like "All projects, All storage" / "2 projects, Folder-scoped"?

full scope details

2. **Secret display**: The `sharedSecret` is stored in the authorization. Should the UI show it (masked with a reveal button), or hide it entirely (since the CLI already has it in its local config)?

masked with reveal

3. **Revoke confirmation**: Should revoking a key show a confirmation dialog ("Are you sure? The CLI at /path/to/dir will lose access"), or just revoke immediately?

yes, have a confirmation

4. **Tab position**: Where should this tab sit in the settings dialog? My suggestion: after "Web Server" (another network-access feature), before "Recovery". Or do you have a preference?

That sounds reasonable.

5. **"Revoke All" button**: Should there be a bulk "Revoke All" action, or just individual revoke buttons?

yes have a revoke all

6. **Website docs**: This is a management UI for an existing desktop feature. Should this be added to the website feature list, or is it too minor to warrant it?

yes, and have screenshots.

We should probably have similar docs and screenshots for all of the settings tabs, not just this one.

## Verification Strategy

This is primarily a **UI feature** with no CRDT, sync, or storage format changes.

**Applicable strategies:**
- **Unit tests** (Jest + React Testing Library): Test the new `CLIAuthSettings` component — renders list, handles empty state, calls revoke API, shows scope summaries
- **SettingsDialog test update**: Verify the new tab appears in the settings dialog

**No manual verification needed** — the IPC APIs already exist and are tested. The UI just needs to call them correctly.


Also, while we're at this, I'm thinking that project configuration should be done the way smart folder configuration is. That is: the smart folders heading has a count and a + button to create a new one. Projects should work the same. Similarly with the three dots item in the smart folder item itself opening up the configuration for that smart folder -- a project should have a three dots item in its row under the Projects section in the left nav to open configuration. With this, we'd remove the projects configuration from the settings panel.

