---
status: active
date: 2026-12-25
tags: [security, post-quantum, ml-dsa, ed25519, entitlements, release-signing, ssh, migration]
---

# Post-Quantum Migration

## Summary

NSA guidance has pulled forward the recommended timeline for migrating away from
classical (non-post-quantum) asymmetric cryptography, given recent advances in the
math underlying factoring/discrete-log attacks — not a hard compliance deadline, but
enough real urgency to act now rather than wait for the original ~2030 target. This ADR
is the single index for that effort: what asymmetric-crypto surfaces existed in NoteCove,
which were migrated, which were deleted instead, and which needed no action because
they were never asymmetric to begin with. It does not introduce new decisions on its
own — each surface's actual design lives in the ADR or code comments cited below; this
document ties them together and records the audit that confirmed nothing was missed.

## Scope

**In scope**, because they used a quantum-vulnerable asymmetric algorithm (Ed25519) or
host an SSH key exchange this project doesn't fully control:

- iOS entitlements/licensing (`EntitlementService`, Ed25519-signed JWTs via CryptoKit)
- Release-manifest signing (`headless-latest.json`, Ed25519 detached signatures)
- `notecove link --ssh` / `notecove serve --ssh` key exchange (delegated to the system
  `ssh` binary)

**Out of scope**, confirmed by audit below to need no PQ work:

- Encryption at rest (NCE1 format: AES-256-GCM, HKDF-SHA256, Argon2id) — symmetric/hash
  primitives only, already quantum-resistant (see "Why encryption-at-rest needed no
  change" below)

## Phase 1: iOS entitlements — removed, not migrated

iOS's `EntitlementService` signed/verified license JWTs with Ed25519 via CryptoKit. Desktop's
equivalent system had already been removed in v1.0.3 (see `ADR/security/entitlements.md`) for
unrelated UX/business reasons, and iOS's copy never actually gated a real feature — BibTeX
gating was never implemented on iOS, so there was no live feature behind this check. Rather
than migrate a signature scheme that wasn't protecting anything, it was deleted outright:
`EntitlementService.swift`, `KeychainService.swift` (its only consumer), `LicenseSettingsView.swift`,
and the `LicensePublicKey.json` bundle resource. See `ADR/security/entitlements.md` for the
full historical record and removal details.

A dead `packages/desktop/src/__mocks__/jose.ts` jest mock and its `jest.config.js` mapper
entry (left over from the earlier desktop removal, no longer referenced once the shared JWT
validator was gone) were cleaned up in the same pass — found during this phase's design-doc
audit, not part of the original removal.

## Phase 2: Node minimum version — enables native ML-DSA

Node's `crypto` module gained native ML-DSA (`crypto.generateKeyPairSync('ml-dsa-65')`, `sign`,
`verify`) once bundling OpenSSL 3.5+, available from Node 24.6.0. This repo's `package.json`
`engines.node` was bumped from `>=18.0.0` to `>=24.6.0` (`.nvmrc` already pinned major `24`, so
no change needed there). A guard test
(`packages/cli/src/headless-install/__tests__/ml-dsa-node-capability.test.ts`) generates a real
`ml-dsa-65` keypair and signs/verifies with it, so a future Node downgrade that silently lost
ML-DSA support would fail CI immediately rather than surface only when release-signing broke in
production. Electron 44.x (desktop's bundled runtime) ships Node 24.18–24.20, comfortably past
the threshold — no desktop-side Node management was needed.

No new npm dependency was added for this: ML-DSA comes from Node's own `crypto` module, consistent
with `ADR/security/encryption-at-rest.md`'s "native crypto only" tenet for this codebase's
cryptographic primitives.

## Phase 3: Release-manifest signing — hybrid Ed25519+ML-DSA

`packages/cli/src/headless-install/release-signing.ts` signs/verifies the headless release
manifest (`headless-latest.json`) with a minisign-shaped scheme built on Node's `crypto` module.
This was the one surface where the Ed25519 signature is still actively protecting something live
(a user running `notecove install-headless` trusts the manifest's signature to detect a tampered
or MITM'd download), so it was migrated rather than removed.

**Design: hybrid, soft rollout, fail closed.** `verifyManifestSignatureHybrid` always requires a
valid Ed25519 signature; it additionally requires a valid ML-DSA-65 signature only when a sidecar
signature file (`headless-latest.json.sig.mldsa65`) is present on the server. This means:

- An older server that hasn't started publishing the ML-DSA sidecar yet still verifies fine
  (no coordinated flag day needed between client and server rollout).
- Once a server does publish the sidecar, a bad ML-DSA signature fails the whole verification —
  never silently ignored. Tampering with (or simply forgetting to regenerate) the ML-DSA sidecar
  is treated the same as tampering with the Ed25519 signature.
- A follow-up ticket should flip this to hard-require ML-DSA once enough time has passed for
  every client in the field to be past the version that understands the sidecar — not scheduled
  by this ADR, just noted as the natural next step.

**Algorithm choice: ML-DSA-65 only.** NIST security level 3, Node's native `'ml-dsa-65'`
identifier. SLH-DSA was considered and explicitly rejected — ML-DSA's lattice-based design has
no known Node-native alternative concern here, and adding a second PQ algorithm alongside it
would add verification cost and code surface with no corresponding benefit for this use case
(a small, infrequently-rotated signing key, not a long-lived high-value target needing
algorithm diversity).

**Tooling updated for dual signing**: `scripts/generate-release-signing-key.cjs` now generates
both keypairs; `scripts/sign-release-manifest.cjs` produces both signature files;
`scripts/upload-headless-release.sh` uploads the ML-DSA sidecar alongside the existing Ed25519
signature file. A new debug tool, `scripts/verify-release-manifest.cjs`, checks the two
signatures independently (unlike the hybrid verifier, which only reports overall pass/fail) —
for diagnosing which half is wrong when a release upload goes sideways. It reads its public keys
directly out of `release-signing.ts`'s source (via a small regex over the file text) rather than
duplicating the hex literals, so it can never drift out of sync with the real verifier.

**The real production ML-DSA keypair is a manual, outside-this-repo step.** Claude/an AI agent
must never generate or commit this key material itself — it's a production signing secret, no
different in kind from the existing Ed25519 private key that already lives outside this repo.
Until a human operator generates it with `scripts/generate-release-signing-key.cjs` and publishes
the resulting public key, `ML_DSA_SIGNING_PUBLIC_KEY_HEX` in `release-signing.ts` is an
intentionally empty placeholder: it cannot validate any real signature, so a manifest that somehow
carried an ML-DSA sidecar today would fail closed rather than silently verify against a key nobody
holds. This is a deliberate, safe default — not a bug to "fix" by filling in a fabricated value.

No NIST known-answer test vectors were needed for ML-DSA's primitive implementation — that's
OpenSSL's responsibility, already tested upstream. This repo's tests only cover the
hybrid-composition and soft-rollout/fail-closed logic, using freshly generated in-test keypairs,
the same pattern the existing Ed25519 tests already used.

## Phase 4: SSH transport — documentation and version guidance, no new code

`notecove link --ssh` and `notecove serve --ssh` never implement their own key exchange: both
shell out entirely to the system's `ssh` binary (see `ADR/architecture/headless-disconnected-mode.md`,
"Wire Protocol"), so post-quantum protection for this transport is a property of the operator's
OpenSSH installation, not something this codebase can implement or migrate. OpenSSH has shipped a
PQ-hybrid key exchange by default since 9.0 (2022, `sntrup761x25519-sha512`), and the
NIST-standardized `mlkem768x25519-sha256` since 9.9 (2024) — once both ends of a connection run
OpenSSH 9.0+, the connection already negotiates post-quantum protection automatically.

Given there is no crypto code to change, this phase's work was: documenting the above in
`ADR/architecture/headless-disconnected-mode.md` and the operator-facing
`website/src/content/howto/access-remotely.md` / `set-up-headless-daemon.md`, plus a one-time,
non-fatal client-side check (`packages/cli/src/lib/ssh-pq-kex-warning.ts`) that warns at startup
if the local `ssh -V` predates OpenSSH 9.9. This is advisory only — it never blocks a connection,
fires once per process (not per sync pass or reconnect), and says nothing about the remote side's
version, which the process has no way to see without actually connecting.

## Why encryption-at-rest needed no change

NCE1 (the storage-directory encryption format; see `ADR/security/encryption-at-rest.md`) uses
AES-256-GCM for content encryption, HKDF-SHA256 for per-file key derivation, and Argon2id for
passphrase-based key derivation. None of these are asymmetric — there is no ECDH, RSA, or other
public-key step anywhere in that flow, so there is nothing for a quantum computer's Shor's-algorithm
attack to target. The only quantum-relevant attack against a symmetric cipher is Grover's
algorithm, which merely halves effective key-search cost; AES-256 under Grover still retains
~128-bit security, the same security level AES-128 has always had against classical attacks. This
was confirmed, not assumed: Phase 1's design-doc audit re-read `encryption-at-rest.md` fresh and
found no asymmetric step to migrate.

## iOS platform constraint (moot, recorded for completeness)

Apple's CryptoKit only gained ML-KEM/ML-DSA support in iOS 26, well above this project's iOS 17.0
deployment target. This was investigated during planning and found not to matter in practice:
entitlements (the only iOS asymmetric-crypto surface) was deleted in Phase 1 rather than migrated,
so no iOS code actually needed ML-DSA, and no iOS deployment-target bump was required for this
migration.

## Verification

- `packages/cli/src/headless-install/__tests__/ml-dsa-node-capability.test.ts` — guards the
  Node-version assumption Phase 3 depends on.
- `packages/cli/src/headless-install/__tests__/release-signing.test.ts`,
  `__tests__/download-release.test.ts` — hybrid signing/verification: genuine, tampered,
  partial-failure, and soft-fallback (sidecar absent) cases.
- `scripts/test-release-scripts.sh`, `scripts/test-upload-headless-release.sh` — bash integration
  coverage for dual-signing tooling and ed25519-only/hybrid upload paths.
- `packages/cli/src/lib/__tests__/ssh-pq-kex-warning.test.ts` — OpenSSH version parsing, the 9.9
  threshold, warning text, and safe behavior when the local check itself fails or is unparseable.
- iOS full XCTest suite — run after entitlements removal to confirm no regressions (three
  pre-existing/flaky failures investigated and confirmed unrelated; see the Phase 1 task history
  for detail).

No e2e/multi-instance/sloppy-sync/crdt-inspection testing was needed anywhere in this migration —
nothing here crosses the sync/CRDT boundary.
