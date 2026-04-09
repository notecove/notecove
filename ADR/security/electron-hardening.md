# Electron Security Hardening

**Status:** Active  
**Tags:** security, electron, fuses, hardening, cli

---

## Overview

NoteCove applies Electron fuse hardening at build time via the `electronFuses` block in `packages/desktop/electron-builder.json5`. Fuses are one-time-per-build bit flags embedded into the Electron binary before code signing — electron-builder applies them automatically via `@electron/fuses`.

This document explains the rationale for each fuse setting, documents known trade-offs, and records open decisions for future revisitation.

---

## Fuse Configuration

The `electronFuses` block applied at build time:

```json5
"electronFuses": {
  "runAsNode": true,
  "enableCookieEncryption": true,
  "enableNodeOptionsEnvironmentVariable": false,
  "enableNodeCliInspectArguments": false,
  "enableEmbeddedAsarIntegrityValidation": true,
  "onlyLoadAppFromAsar": true,
  "loadBrowserProcessSpecificV8Snapshot": false,
  "grantFileProtocolExtraPrivileges": false,
  // wasmTrapHandlers: not configurable via electron-builder 26.x; defaults to enabled
}
```

### Per-fuse rationale

| Fuse                                    | Setting               | Rationale                                                                                                                                                                                                                                                                                                                 |
| --------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `runAsNode`                             | `true` (keep enabled) | **CLI dependency** — see "RunAsNode and the CLI" below                                                                                                                                                                                                                                                                    |
| `enableCookieEncryption`                | `true`                | Safe: NoteCove has zero cookie usage (`session.cookies`, `document.cookie`). Defense-in-depth if cookies are ever introduced. One-way transition — enabling is safe, disabling requires a migration.                                                                                                                      |
| `enableNodeOptionsEnvironmentVariable`  | `false`               | Prevents `NODE_OPTIONS` environment variable from injecting arbitrary code (e.g. `--require malicious.js`). No legitimate production use.                                                                                                                                                                                 |
| `enableNodeCliInspectArguments`         | `false`               | Prevents `--inspect`/`--debug` from opening a TCP debugging port. The default-on setting is a significant RCE vector that allows any local process to attach a debugger.                                                                                                                                                  |
| `enableEmbeddedAsarIntegrityValidation` | `true`                | Validates the SHA256 hash of `app.asar` at runtime. The app terminates on mismatch, preventing tampering with the packaged JavaScript. Must be paired with `onlyLoadAppFromAsar`.                                                                                                                                         |
| `onlyLoadAppFromAsar`                   | `true`                | Required companion to `enableEmbeddedAsarIntegrityValidation`. Prevents an attacker from placing a loose `app.js` file next to the binary to bypass the integrity check.                                                                                                                                                  |
| `loadBrowserProcessSpecificV8Snapshot`  | `false`               | No benefit for NoteCove's architecture — `contextIsolation` already provides the intended isolation.                                                                                                                                                                                                                      |
| `grantFileProtocolExtraPrivileges`      | `false`               | Removes cross-origin `file://` fetch and service worker registration privileges. Safe for NoteCove: all windows are loaded via `loadFile()` for initial HTML only; the renderer communicates exclusively via IPC, never making cross-origin `file://` requests from JavaScript. Tested at build time before each release. |
| `wasmTrapHandlers`                      | not set               | Not configurable via electron-builder 26.x (rejected as unknown property). Defaults to enabled — no action needed.                                                                                                                                                                                                        |

---

## RunAsNode and the CLI

`RunAsNode` (`true` — enabled) is the one deliberate exception to the "harden everything" posture.

The `notecove` and `notecove-admin` CLI tools are distributed as JavaScript bundles that use the NoteCove Electron binary as a runtime. The runner script (generated by `packages/cli/scripts/bundle.mjs` and `packages/admin-cli/scripts/bundle.mjs`) invokes:

```bash
ELECTRON_RUN_AS_NODE=1 /path/to/NoteCove.app/Contents/MacOS/NoteCove cli.cjs "$@"
```

This is the **primary** execution path. System Node.js is a fallback only. Disabling `RunAsNode` would break the CLI for all users without a separate Node.js installation.

**Threat model:** The `RunAsNode` attack vector requires an attacker to already have user-level code execution on the machine. For a personal notes app this risk is acceptable.

**Revisit when:** There is appetite for a standalone CLI binary (e.g. via Bun compile or `pkg`). Compiling a self-contained CLI binary would eliminate the `ELECTRON_RUN_AS_NODE` dependency entirely and allow this fuse to be disabled.

---

## Known Gap: Unpacked Native Modules

Files in `app.asar.unpacked` — `.node`, `.dylib`, `.so`, `.dll`, `sharp`, `@img/*` — are **not** covered by ASAR integrity validation. An attacker with filesystem write access could replace these native binaries.

**Decision:** Accept this risk. The gap requires local filesystem write access, which implies a higher-level compromise than the fuse hardening is designed to prevent. The fuses + ASAR integrity still eliminate the much easier attack of patching the bundled JavaScript directly.

**Mitigation options (deferred):**

- Post-build SHA256 manifest: compute hashes of unpacked files at build time, verify at startup (~50ms startup cost)
- Separate macOS codesign of `.node` files (advanced, rarely needed for consumer apps)

---

## CVE-2024-46992

CVE-2024-46992 describes an ASAR integrity bypass on Windows in certain fuse configurations. It was patched in Electron 32.x/33.x/34.x. NoteCove ships Electron 39.x — **not affected**.

Action: no mitigation required beyond keeping Electron up to date.

---

## Source Code Protection

NoteCove ships readable/minified JavaScript in `app.asar`. This is consistent with VS Code, Slack, and Discord.

**Decision (Tier 1):** No obfuscation. The fuse hardening in this ADR provides real, meaningful security (preventing JS tampering, blocking debug attachment). Obfuscation provides a much weaker guarantee at meaningful maintenance cost.

**If this changes:** The progression would be:

1. Light obfuscation — add `javascript-obfuscator` as a Rollup plugin (Tier 2)
2. V8 bytecode — enable `bytecode: true` in `electron.vite.config.ts` (Tier 3, breaks stack traces and `Function.prototype.toString`)

---

## Platform Coverage

| Platform | ASAR Integrity                                                           | Fuse Application                                             |
| -------- | ------------------------------------------------------------------------ | ------------------------------------------------------------ |
| macOS    | Full — hashes in Info.plist, covered by codesign                         | Applied before signing                                       |
| Windows  | Full (Electron 30+) — hashes in binary resource, covered by Authenticode | Applied before signing                                       |
| Linux    | No runtime effect for ASAR integrity fuse                                | Other fuses (EnableNodeCliInspectArguments etc.) still apply |

---

## Verification

After every production build, the release process (`.claude/commands/release.md` step 1.7.5) runs:

```bash
npx @electron/fuses read --app /path/to/NoteCove.app
```

Expected output confirms: `EnableNodeCliInspectArguments` and `EnableNodeOptionsEnvironmentVariable` disabled; `EnableEmbeddedAsarIntegrityValidation`, `OnlyLoadAppFromAsar`, and `EnableCookieEncryption` enabled.

A Jest unit test (`packages/desktop/src/main/__tests__/electron-builder-config.test.ts`) validates that the `electronFuses` block in `electron-builder.json5` contains the correct values as a regression guard.
