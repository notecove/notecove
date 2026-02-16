# Questions - Fix Dependabot Vulnerabilities

## Summary of Vulnerabilities

10 open Dependabot alerts (6 high, 2 moderate, 2 low):

| #   | Package                       | Severity | Current     | Patched | Direct/Transitive     | Location                                      |
| --- | ----------------------------- | -------- | ----------- | ------- | --------------------- | --------------------------------------------- |
| 1   | markdown-it                   | Medium   | 14.1.0      | 14.1.1  | Direct in shared      | `packages/shared`                             |
| 2   | @isaacs/brace-expansion       | High     | 5.0.0       | 5.0.1   | Transitive            | `packages/desktop` via glob/minimatch         |
| 3   | fastify (Content-Type bypass) | High     | 5.6.2       | 5.7.2   | Direct in desktop     | `packages/desktop`                            |
| 4   | fastify (DoS sendWebStream)   | Low      | 5.6.2       | 5.7.3   | Direct in desktop     | `packages/desktop`                            |
| 5   | diff                          | Low      | 4.0.2       | 4.0.4   | Transitive (dev-only) | jest → ts-node → diff                         |
| 6   | tar (Hardlink Traversal)      | High     | 6.2.1/7.5.2 | 7.5.7   | Transitive (dev-only) | electron-builder/@electron/rebuild            |
| 7   | lodash                        | Medium   | 4.17.21     | 4.17.23 | Transitive (dev-only) | electron-builder → flatpak-bundler/winstaller |
| 8   | tar (Race condition)          | High     | 7.5.2       | 7.5.4   | Transitive (dev-only) | (same as #6)                                  |
| 9   | tar (Symlink Poisoning)       | High     | 7.5.2       | 7.5.3   | Transitive (dev-only) | (same as #6)                                  |
| 10  | preact                        | High     | 10.28.0     | 10.28.2 | Transitive            | vitepress → @docsearch/js → preact            |

## Relevant Design Documents

None — this is a dependency update task, not a feature implementation.

## Proposed Approach

### Direct dependency bumps (straightforward)

1. **fastify** `^5.6.2` → `^5.7.3` in `packages/desktop/package.json` (fixes both fastify CVEs)
2. **markdown-it** `^14.1.0` → `^14.1.1` in `packages/shared/package.json`

### pnpm overrides for transitive dependencies

Add/update these in root `package.json` under `pnpm.overrides`:

3. **@isaacs/brace-expansion**: `"@isaacs/brace-expansion@<=5.0.0": ">=5.0.1"`
4. **preact**: `"preact@>=10.28.0 <10.28.2": ">=10.28.2"`
5. **tar**: Broaden existing `"tar@7.5.1": ">=7.5.2"` to `"tar@<7.5.7": ">=7.5.7"` — this forces ALL tar versions (including 6.x) to 7.5.7. Since tar is only used in dev tooling (electron-builder, @electron/rebuild, node-gyp), this is low risk. If it breaks the build, we can narrow it.
6. **lodash**: `"lodash@>=4.0.0 <=4.17.22": ">=4.17.23"`
7. **diff**: `"diff@>=4.0.0 <4.0.4": ">=4.0.4"`

Then run `pnpm install` to regenerate the lockfile.

## Questions for You

1. **tar 6.x → 7.x override**: The tar override will force tar 6.2.1 (used by electron-builder/rebuild) up to 7.5.7, which is a major version jump. Since tar is only used during build/package time, this should be safe, but there's a small chance it breaks electron-builder. Are you OK with this aggressive override, or would you prefer I try bumping electron-builder first to see if a newer version uses tar 7.x natively?

Let's run a test to see that things don't break

2. **Scope**: Should I just do the minimum to close all 10 alerts (direct bumps + overrides + lockfile update), or do you also want me to try bumping parent packages (e.g., electron-builder, vitepress) to reduce the need for overrides?

try bumping the parent packages

## Verification Strategy

This is a dependency update — no new features or code changes beyond package.json and lockfile.

| Strategy                  | Tests                                                           | Status                |
| ------------------------- | --------------------------------------------------------------- | --------------------- |
| CI suite                  | `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` | 🟥 To Do              |
| Lockfile audit            | Verify `pnpm why <pkg>` shows patched versions                  | 🟥 To Do              |
| GitHub alert verification | Check Dependabot alerts are resolved after push                 | 🟥 To Do (post-merge) |

No new tests needed — existing tests verify nothing is broken by the version bumps.
