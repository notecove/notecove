---
status: superseded
date: 2026-04-15
superseded-date: 2026-12-24
tags: [security, entitlements, licensing, jwt, ed25519, desktop, ios, bibtex]
---

# Entitlement System (REMOVED on desktop and iOS)

> **Superseded 2026-04-28 (desktop), 2026-12-24 (iOS).** The desktop
> license-key/entitlement system was removed in v1.0.3 — BibTeX is now
> available to all users. The eager keytar read at startup was bewildering
> users (it asked for keychain access on first launch with no in-app
> explanation), and license-gating without paid distribution was generating
> friction without revenue. The shared `@notecove/shared/entitlements`
> module, desktop `keytar`/`jose` deps, `LicenseSettings` UI, license IPC
> handlers, and `ENTITLEMENT_PUBLIC_KEY` release-build env var have all been
> removed. The dead desktop `jose` jest mock (no longer imported anywhere
> once the shared validator was removed) was cleaned up during the iOS
> removal below.
>
> iOS's own `EntitlementService` (Ed25519-signed JWTs via CryptoKit) was
> removed as part of the post-quantum-migration effort
> (`ADR/security/post-quantum-migration.md`): iOS never actually gated a
> real feature (see "iOS — future gating" below — BibTeX gating was never
> implemented there), so rather than migrate this Ed25519 (quantum-vulnerable)
> signature scheme to ML-DSA, it was deleted outright along with
> `KeychainService.swift` (its only consumer), `LicenseSettingsView.swift`,
> and the `LicensePublicKey.json` bundle resource. The original design
> follows for historical reference only — no entitlement/licensing system
> exists on any platform as of this date.

## Summary

NoteCove uses Ed25519-signed JWTs to gate premium features. The license key is a JWT; its validity is checked at startup and on activation; features are gated behind `isFeatureEntitled(feature)` checks throughout the app.

## Decision

### JWT Format

License keys are JWTs signed with an Ed25519 key pair (EdDSA algorithm, `kid: notecove-license-v1`).

**Payload fields:**

| Field         | Type              | Description                                   |
| ------------- | ----------------- | --------------------------------------------- |
| `sub`         | string            | Unique subject identifier                     |
| `email`       | string            | Licensee email (display only)                 |
| `features`    | string[]          | Feature IDs granted by this license           |
| `licenseType` | string            | `one_time` or `subscription`                  |
| `issuedAt`    | number (epoch s)  | When the license was issued                   |
| `expiresAt`   | number or null    | Expiry epoch seconds; `null` = perpetual      |
| `exp`         | number (optional) | Standard JWT expiry (also checked if present) |

**Feature IDs:**

| ID       | Feature             |
| -------- | ------------------- |
| `bibtex` | BibTeX sync support |

### Key Management

Keys are generated with `pnpm license:gen-keypair` (see `LICENSE_TOOLS.md`):

- **Private key** (`notecove-license-private.jwk.json`) — used to sign licenses; kept secret on the signing machine
- **Public key** (`notecove-license-public.jwk.json`) — embedded in each platform to verify licenses

Signing a license: `pnpm license:gen-license --private-key <path> --email <email> --features bibtex`

> These are internal developer scripts in `packages/desktop/tools/` run via `tsx`. They are not bundled into the app.

### Validator (shared)

`@notecove/shared` exports `EntitlementValidator` with a pure `validateLicense(jwt, publicKeyJwk)` function. It:

1. Verifies the Ed25519 signature using `jose`
2. Checks `exp` / `expiresAt` for expiry
3. Returns a discriminated union `{ valid: true, payload }` or `{ valid: false, reason }`

The shared validator has no platform-specific dependencies and is tested independently.

### Desktop Platform

**Public key delivery:** `ENTITLEMENT_PUBLIC_KEY` environment variable (JSON string of the public key JWK). If the variable is absent in a packaged build, the entitlement service is not initialized and all premium features are unavailable.

**JWT storage:** macOS Keychain via `keytar` (service=`notecove`, account=`license`). Falls back to checking `NOTECOVE_LICENSE_KEY` env var (useful for CI or headless environments).

**Dev bypass:** When running from source (`!app.isPackaged`) AND `ENTITLEMENT_PUBLIC_KEY` is not set, the service is created in `devMode: true` and all features are granted automatically. If `ENTITLEMENT_PUBLIC_KEY` IS set (even in dev), real signature verification is used — useful for testing the license flow end-to-end without a packaged build.

**IPC channels:**

| Channel              | Direction       | Description                          |
| -------------------- | --------------- | ------------------------------------ |
| `license:getStatus`  | renderer → main | Returns current `LicenseStatus`      |
| `license:activate`   | renderer → main | Validates JWT and stores in Keychain |
| `license:deactivate` | renderer → main | Removes JWT from Keychain            |
| `license:changed`    | main → renderer | Broadcast after activate/deactivate  |

**Renderer context:** `EntitlementsProvider` / `useEntitlements()` in `contexts/EntitlementsContext.tsx` — loads status on mount, subscribes to `license:changed`, exposes `isEntitled(feature)`.

**Settings UI:** `LicenseSettings` tab in `SettingsDialog` (between Pomodoro and Advanced).

### iOS Platform

**Public key delivery:** `LicensePublicKey.json` bundle resource (copied into the app bundle at build time). Replace the placeholder `x` value with the base64url-encoded raw bytes of your Ed25519 public key before shipping.

**JWT storage:** iOS Keychain via `Security.framework` (`kSecClassGenericPassword`, service=`notecove`, account=`license`, `kSecAttrAccessibleAfterFirstUnlock`).

**JWT validation:** `CryptoKit.Curve25519.Signing.PublicKey` — parses the `x` field from the JWK, verifies the Ed25519 signature over `header.payload`, then decodes and checks claims.

**Dev bypass:** `#if DEBUG` — `EntitlementService.initialize()` sets a synthetic active status with all features granted; no Keychain or JWT validation is performed.

**Settings UI:** `LicenseSettingsView` embedded in `SettingsView` (before the Legal section).

### Feature Gating Patterns

**Desktop — IPC handlers:**

```typescript
function requireBibtex(ctx: HandlerContext): void {
  if (!ctx.entitlementService?.isFeatureEntitled(Feature.BIBTEX)) {
    throw new EntitlementError(Feature.BIBTEX);
  }
}
```

Called at the top of `handleGetSettings`, `handleSetSettings`, and `handleReload` in `bibtex-handlers.ts`. `handleSelectFile` and `handleLookupDOI` are not gated (they are UI conveniences, not data-access operations).

**Desktop — BibTeX watcher startup:**

```typescript
if (deps.entitlementService?.isFeatureEntitled(Feature.BIBTEX)) {
  void bibTeXWatcher.startAll();
}
```

The watcher is never started for un-entitled users; it will not consume file-system watchers or perform background imports.

**Desktop — Settings tab:**

The BibTeX tab in `SettingsDialog` has `entitlement: 'bibtex'` in its `TabConfig`. The `visibleTabs` filter calls `isEntitled('bibtex')` and excludes the tab when not entitled.

**iOS — future gating:**

Use `EntitlementService.shared.isFeatureEntitled("bibtex")` to conditionally show export buttons or BibTeX-specific UI when that functionality is added to iOS.

### Error Handling

Desktop IPC handlers that require entitlement throw `EntitlementError` (from `entitlements/entitlement-error.ts`). The renderer can detect `EntitlementError` by checking `error.name === 'EntitlementError'` and show an appropriate upgrade message rather than a generic error.

### Why Ed25519 / JWTs

- **Offline validation** — no network call needed; validation is pure crypto
- **Tamper-evident** — the license payload is integrity-protected by the signature
- **Standard format** — JWT tooling is widely available; `jose` provides well-audited verification
- **Short keys** — Ed25519 keys are 32 bytes; compact in bundle resources and env vars
- **No revocation infrastructure** — perpetual licenses are valid forever; subscription licenses carry their own expiry

### Why Not a Server-Side Check

A server-side license check would require internet connectivity and a server to maintain. For a local-first tool, offline-capable validation is strongly preferred. Revocation is handled by expiry dates on subscription licenses; perpetual license holders are trusted indefinitely.

## Consequences

- Key rotation requires an app update (new `LicensePublicKey.json` / new `ENTITLEMENT_PUBLIC_KEY`)
- Leaked private keys allow forging licenses; keep `notecove-license-private.jwk.json` out of source control
- Dev mode is compile-time (`!app.isPackaged` on desktop, `#if DEBUG` on iOS) — it cannot be enabled in production builds without recompiling

## Files

All files below have been **removed** (desktop in v1.0.3; iOS on 2026-12-24). Listed for
historical reference only — none exist in the current tree.

| File                                                                        | Purpose                                                            |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `packages/shared/src/entitlements/validator.ts`                             | Shared Ed25519 JWT validator                                       |
| `packages/shared/src/entitlements/types.ts`                                 | `LicensePayload`, `ValidationResult`, `Feature` enum               |
| `packages/desktop/src/main/entitlements/desktop-entitlement-service.ts`     | Desktop platform service                                           |
| `packages/desktop/src/main/entitlements/entitlement-error.ts`               | `EntitlementError` class                                           |
| `packages/desktop/src/main/ipc/handlers/license-handlers.ts`                | Desktop IPC handlers                                               |
| `packages/desktop/src/preload/api/license-api.ts`                           | Preload bridge                                                     |
| `packages/desktop/src/renderer/src/contexts/EntitlementsContext.tsx`        | Renderer context/hook                                              |
| `packages/desktop/src/renderer/src/components/Settings/LicenseSettings.tsx` | Desktop license UI                                                 |
| `packages/desktop/src/__mocks__/jose.ts`                                    | jest mock for jose (ESM-only compat); removed 2026-12-24 once dead |
| `packages/ios/NoteCove/Services/KeychainService.swift`                      | iOS Keychain access; removed 2026-12-24                            |
| `packages/ios/NoteCove/Services/EntitlementService.swift`                   | iOS JWT validation + feature checks; removed 2026-12-24            |
| `packages/ios/NoteCove/Views/LicenseSettingsView.swift`                     | iOS license UI; removed 2026-12-24                                 |
| `packages/ios/NoteCove/Resources/LicensePublicKey.json`                     | iOS public key bundle resource; removed 2026-12-24                 |
| `packages/desktop/tools/gen-keypair.ts`                                     | Key pair generation tool (`pnpm license:gen-keypair`)              |
| `packages/desktop/tools/gen-license.ts`                                     | License signing tool (`pnpm license:gen-license`)                  |
| `LICENSE_TOOLS.md`                                                          | Key generation and signing workflow                                |
