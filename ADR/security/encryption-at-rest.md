---
status: active
date: 2026-10-17
tags: [security, encryption, aes-gcm, hkdf, argon2id, nce1, key-slots, storage, crdt]
---

# Encryption at Rest

An encrypted Storage Directory (SD) stores every content file as ciphertext, so a cloud sync
provider (Google Drive, Dropbox, iCloud, OneDrive) cannot read notes, tasks or media.
Implementors **must** read this before touching file I/O in an encrypted SD, the key files,
or SD conversion.

Source: GitHub issue notecove/notecove#26. The earlier design (derived nonces) is kept at the
end as historical context, with the reason it was rejected.

---

## Threat Model

- **Defended against:** the cloud provider (and anyone with read access to the synced
  directory) reading content. Also a stolen copy of the synced directory without the
  passphrase.
- **Not defended against:** an attacker on a running, unlocked machine; a malicious cloud
  provider that _modifies_ files (tampering is detected per frame by GCM, but deletion,
  truncation at a frame boundary and rollback to an older file version are not prevented);
  anyone who already unlocked the SD (see Key Slots, "Changing the passphrase").
- **Visible to the provider (accepted):** filenames and directory structure (including item
  IDs, profile and instance IDs, timestamps), file sizes (ciphertext size, plus per-frame
  overhead), modification times, and the `SD_ID`, `SD_VERSION`, `keys/` and `MIGRATED_TO` files.
- **Not encrypted (local state):** the SQLite database, thumbnail cache, and temporary
  decrypted files handed to external consumers (see Plaintext Hand-off). Enabling encryption
  shows a warning that the local database is not encrypted. Database encryption (SQLCipher)
  is a separate follow-up.

---

## Format: NCE1

Every encrypted file has a header followed by frames.

All integers are little-endian. Implemented in `packages/shared/src/crypto/nce1.ts`.

```
header (53 bytes): magic "NCE1" (4) | version u8 = 1 | keyId (16) | salt (32 random bytes)
frame:             len u32le | nonce (12 random bytes) | ciphertext (len bytes) | tag (16 bytes)
```

- `len` is the **plaintext** length, so a frame occupies `len + 32` bytes on disk and the
  logical (decrypted) size and every frame's logical offset are computed by scanning lengths,
  without decrypting. A `len` above 16 MiB is a format error, not a torn tail.
- AAD for every frame is `header bytes || len field`. This binds frames to the file's keyId
  and authenticates the otherwise-plaintext length prefix. Frame index is deliberately not in
  the AAD (the adapter's `appendFile` cannot know it without re-reading the file).

- `fileKey = HKDF-SHA256(contentKey, salt, info = "notecove-nce1-file")`. A fresh random salt
  per file means no two files share a key.
- Cipher: AES-256-GCM. The nonce is **random per frame**, drawn from a CSPRNG and stored in the
  frame.
- Frame boundaries: logs get one frame per append; blobs (snapshots, media, small files) use
  64 KiB frames, so large media supports ranged reads without decrypting the whole file.
- An incomplete final frame (short read) is dropped on read and reported, the same as a torn
  record in a plaintext log; a writer reopening its own file cuts back to the last complete
  frame before appending. A complete final frame that fails its tag is an error by default,
  because with an unverified key it is indistinguishable from a wrong key; it is tolerated as
  a torn tail only once the key has been verified by an earlier frame or a previous open.
  Failure in any non-final frame is always an error.
- `keyId` names which content key encrypted the file, so keys can rotate (#27) without
  re-encrypting everything at once.

### Why random nonces and per-file keys

The original design derived the nonce from `(filename, offset)` and so had to prove that no
`(filename, offset)` pair is ever written twice (the audit below). That is fragile: it makes
the crypto layer's safety depend on every writer on every platform never overwriting a path,
including after a crash. With a random 96-bit nonce under a per-file key, a rewrite at the same
path is a fresh file key and fresh nonces, so atomic temp+rename, in-place rewrites and
crash-retry are all safe. The cost is 32 bytes per frame (4 length + 12 nonce + 16 tag, tag being common
to any AEAD) plus 53 bytes per file (header).

The random nonce also stays necessary after the torn-tail fixes (Phase 0). Rotating to a new
file after a torn tail keeps _plaintext_ offsets honest; it does not make nonce reuse
impossible, because the encrypting adapter only sees `appendFile` and cannot know a frame index
without re-reading the file, and torn-tail detection cannot be perfect (a crash can leave a
complete but garbage frame; cloud sync can deliver partial or duplicate files).

### Libraries

Native crypto only: Node `crypto` on desktop and CLIs, CryptoKit on iOS. Argon2id uses
`hash-wasm` (WASM), which must be listed in the electron-builder ASAR allowlist, or the
packaged app fails while dev, Jest and e2e pass. All access goes through a `CryptoProvider`
interface in `packages/shared`.

---

## Logical Offsets

The encrypting `FileSystemAdapter` presents **plaintext** offsets and sizes to everything above
it. `stat().size` is the logical size, `readFile(path, {offset})` is a logical offset, and
`appendFile` returns logical positions. Consequences:

- Vector clocks (`file`, `offset`), `sequence_state.current_offset`, activity watermarks and
  DB caches are unchanged and mean the same thing on plaintext and encrypted SDs.
- Conversion between plaintext and encrypted SDs, and cross-SD moves, are **logical copies**
  (read plaintext through one adapter, write through the other), never byte copies.
- The adapter keeps an incremental per-path decrypt cache, because a frame per append would
  otherwise make "read the whole activity log every poll" and "stat = logical size" O(frames).

---

## Key Model

One key set per SD, in `{SD}/keys/`:

| File                 | Written                  | Contents                                                                    |
| -------------------- | ------------------------ | --------------------------------------------------------------------------- |
| `keys/KEYINFO`       | once, at SD creation     | `keyId`, KDF identifiers, creation time. Never rewritten.                   |
| `keys/{slotId}.slot` | once per slot, immutable | The content key wrapped by a key-encryption key (KEK) for one unlock method |

`keyId` and `slotId` are 26-character Crockford base32 IDs (`uuid-encoding.ts`).

- **Slot kinds:** `passphrase` (KEK = Argon2id of the passphrase; parameters stored in the slot)
  and `recovery` (KEK from a generated recovery key shown once at creation, which the user must
  acknowledge). #27 extends this with per-user slots and rotation via a new `keyId`.
- **Why files, not one mutable key file:** every file is written exactly once by one instance,
  so concurrent writers and slow cloud replication cannot corrupt the key set.
- **Unlocking:** try each slot until one unwraps. "Keys not yet synced" (no slot visible yet) and
  an unknown `keyId` are retryable states, not errors.

### Adding, changing and removing slots

- **Add:** write a new `{slotId}.slot`.
- **Change passphrase:** add a new passphrase slot, then delete the old one by its slotId.
  Concurrent changes on two devices leave two slots, never zero.
- **Removal rules** (enforced in `SdKeyMaterial`): delete only the named slotIds; never delete
  the last passphrase slot; never delete the recovery slot automatically; a missing file counts
  as success.
- **Tenet:** removal deletes a file written by another instance. This is the third whole-file
  deletion permitted by the single-writer tenet (with snapshot cleanup and hard delete); see
  `storage/Storage_Implementation_Tenets.md`, Implementation Details item 7.
- **Changing the passphrase does not revoke anyone who already unlocked the SD.** They hold the
  content key. Revocation means re-encrypting to a new SD (new content key, new `SD_ID`). The UI
  and website docs say so.

---

## Local Unlock and Locking

- Each desktop profile stores an SD's unlock secret locally in one of two modes:
  **passwordless** (the content key is cached via Electron `safeStorage`) or **local password**
  (a password chosen independently of the SD passphrase, entered at startup/unlock).
- Where no OS keyring exists (Linux without a secret service, `basic_text` backend), password
  mode is forced.
- Lock and auto-lock (Settings → Security, default off) apply to password-mode SDs only. Locking
  drops the key from memory and tears down the SD's storage activity; a locked SD is skipped at
  startup and by sync (it is never treated as "caught up").
- The key source is an interface so a headless daemon can supply keys; it treats an SD it can't
  unlock as locked.

---

## SD_VERSION 2

Encrypted SDs write `SD_VERSION` = `2`, so clients that predate encryption refuse the SD instead
of reading ciphertext as corrupt data. iOS builds that support encryption (see "iOS" below) open
version 2 SDs; iOS builds that predate it show a friendly refusal message and never write into one.

### Plaintext allowlist

`SD_ID`, `SD_VERSION`, `keys/KEYINFO`, `keys/*.slot` and `MIGRATED_TO` are plaintext; everything
else is NCE1. `SD_ID` is written with temp+rename and is write-once.

---

## Converting an SD

Encrypting or decrypting an existing SD **copies it to a new directory with a new `SD_ID`**.
The user then switches profiles to the copy. Old clients are locked out of an encrypted copy by
`SD_VERSION` 2. The converter (`SdTranscoder`, in `packages/shared`) refuses SDs that still
contain legacy `.yjson` files, whose flag-byte protocol would collide with NCE1.

### MIGRATED_TO protocol

1. Write `MIGRATED_TO` (naming the target `SD_ID` and location) into the **old** SD. This freezes
   other writers: an instance that sees it stops writing, goes read-only with a banner, and tells
   the user to attach the new copy.
2. Copy logically, through adapters for each side.
3. Verify (Y.Doc equality per item).
4. Finalise. The old SD can then be deleted (with a warning, because it is the only plaintext
   copy / the only copy usable by old clients).

Crash points between steps are recoverable: `MIGRATED_TO` present with no complete copy means
the user can restart the copy or remove the file.

### Cross-SD moves

A note or task moved between SDs is a logical transcode through the two adapters. The
encrypted→plaintext direction requires explicit user confirmation (UI, and a CLI flag), because
it removes protection. The `moved/` mapping file contains the target SD and ID, so it is
encrypted.

---

## Plaintext Hand-off to External Consumers

Some consumers need real files or ranged HTTP: the system opener for attachments, thumbnails,
and the `nc-video` protocol handler. For these, a `DecryptedTempService` writes plaintext to a
temp location with a defined lifecycle (cleaned on lock, quit and startup), and `nc-video`
streams ranges from the decrypting adapter directly. This is a known local plaintext exposure
and is covered in the warning popup text.

---

## iOS

iOS reads and writes the same on-disk format as desktop. Nothing about the format is iOS-specific;
the implementation is Swift-native (CryptoKit for AES-GCM/HKDF, the Argon2Swift package for Argon2id,
pinned by revision in `project.yml`). The shared test vectors and the fixtures in
`packages/ios/fixtures/` (generated from the TypeScript implementation, plus an admin-CLI-made SD)
keep the two in step.

- **One gateway.** All iOS SD content I/O goes through `SDFileGateway` (`NoteCove/Storage/`),
  the Swift counterpart of the desktop `getSdFileSystem()` adapter. It passes plaintext through
  outside registered SDs and for the plaintext allowlist, and encrypts/decrypts everything else.
  `GatewayBypassGuardTests` scans the iOS sources for direct content APIs; each exception in its
  allowlist carries a reason. Structural calls (listing, existence, mkdir) stay direct because
  file names are plaintext by design. Sizes above the gateway are logical (`gateway.stat`).
- **Key registry.** `SDKeyRegistry` maps SD roots to unlocked/locked/frozen state by longest
  path-prefix. Paths are normalised first: `/var`, `/tmp` and `/etc` are symlinks into
  `/private`, and a root registered under one spelling must match files reached via the other.
  Missing this wrote plaintext logs into an encrypted SD (found by the Phase 7 plaintext audit).
  `.`/`..` components are collapsed the same way, and the gateway's decrypted cache is keyed on
  the normalised path. As a backstop the gateway fails closed: a write the registry did not claim
  is refused (`unregisteredEncryptedSD`) if the folder holding `SD_ID` also holds `keys/KEYINFO`.
- **Reads of in-flight files.** Torn, empty or not-yet-downloaded (`.icloud` placeholder) files are
  reported as not-ready or truncated to the last whole frame, never as ciphertext or plaintext
  content. A torn tail is cut back before the next append. Large uniform-frame files (attachments)
  are read by range, decrypting only the frames that overlap.
- **Key storage.** The content key is kept per SD in the Keychain (`AfterFirstUnlockThisDeviceOnly`,
  one record per SD), either raw (**passwordless**, gated by Face ID / Touch ID when available) or
  wrapped under a **local password** (Argon2id 32 MiB, t=2; AES-GCM with the sdId and keyId as AAD).
  The raw passphrase is never stored. Keychain items survive app deletion, so a fresh install
  (no UserDefaults marker) deletes any it finds at launch.
- **Locking.** `SDLockPolicy` locks every encrypted SD after the app has been in the background
  for `encryptedSDLockDelaySeconds` (default 60 s, configurable in Settings), drops decrypted caches
  and wipes exported plaintext, then re-opens passwordless SDs on foreground. Sync, background sync,
  Nearby sync and the CRDT manager skip locked SDs; a locked SD is never treated as caught up.
- **Unlocking costs memory.** An Argon2id derivation at the production parameters uses about 64 MiB
  for under a second on a current device; it runs off the main actor and cannot be interrupted once started.
- **Plaintext hand-off.** Sharing, QuickLook, PDF/video thumbnails, video metadata and the `Range`
  requests of the image/video scheme handler use `gateway.exportPlaintextCopy`, `readRange` or a
  short-lived decrypted temporary file (`DecryptedTempService`), wiped on lock, SD removal and launch.
  The local database and thumbnail cache are not encrypted, as on desktop.
- **Create flow invariants.** `EncryptedSDSetup` writes key material first, `SD_VERSION` 2, and
  `SD_ID` last via temp+rename, so a partly created SD is never taken for a usable one. It refuses
  a non-empty folder and removes what it created on failure.
- **Recovery key.** It is shown once at creation and not stored. If the app is killed while that
  screen is open, the SD exists without a saved recovery key; the passphrase still works.
- **Verification.** Desktop and iOS are exercised against each other in
  `packages/desktop/e2e/ios-encrypted-sd-sync.spec.ts` (real XCUITests on the simulator) and the key-free
  scanner (`sd-scan-plaintext`) is run over the iOS-written SD. Sloppy-sync cases are in
  `EncryptedSDSloppySyncTests`. Real-device checks (Face ID, Argon2id timing/memory, ranged video
  playback in WKWebView, background locking) are in `ADR/testing/ios-testing.md`.

---

## Tooling

- `notecove sd status | unlock | lock`. These are not CRDT-mutating, so they are excluded from
  the CLI endpoint-sync registry.
- admin-cli: `sd-keyinfo`, `decrypt-cat` (pipe into `dump-crdtlog` / `dump-snapshot`),
  `sd-encrypt`, `sd-decrypt`, `sd-scan-plaintext` (audit for plaintext, no secret needed), and every
  read/write command is key-aware.
- The storage inspector and binary parser understand the NCE1 layer.
- Testing: a no-plaintext SD scanner (crdt-inspection) runs after e2e scenarios and is reusable
  as a Jest helper; existing storage suites are parameterised over the encrypting adapter.

---

## Implementation Invariants

1. Every desktop read/write of SD files goes through the single `getSdFileSystem()` factory
   adapter; a lint rule forbids constructing raw adapters elsewhere.
2. Nonces are random per frame; file keys are per file. Never derive a nonce.
3. Offsets above the adapter are logical. Never leak ciphertext offsets.
4. Key slot files are write-once; removal follows the rules above.
5. Never write plaintext content into an SD whose `SD_VERSION` is 2.
6. No test or tool may claim an SD is "caught up" because it is locked.

---

# Historical: Nonce Safety Audit (superseded design)

> **Superseded.** Everything below documents the earlier plan, where the nonce was
> `BLAKE3(filename || offset)[0:12]` under one content key shared by the whole SD. It was
> rejected: its safety depended on proving that no `(filename, offset)` was ever rewritten, and a
> single missed write path (in-place patch, compaction rename, profile presence updates) is a
> catastrophic nonce reuse. NCE1 uses random nonces and per-file keys, so none of the
> "unsafe" verdicts below constrain it. The audit is kept because it is an accurate inventory of
> how each file type is written, and it explains why derived nonces were abandoned. Legacy
> `.snapshot` and `.yjson` files are still not supported in encrypted SDs, for a different
> reason: the transcoder refuses SDs that contain them.

### Nonce Scheme (historical)

Each encrypted record uses **AES-256-GCM** with a nonce derived from the file's position in
the SD:

```
nonce = BLAKE3(filename || uint64_le(record_offset))[0:12]
```

No nonce is stored in the file — it is recomputed on every read and seek. This gives
zero per-record storage overhead and enables efficient random-access decryption.

**Why filename must be included in the nonce:** A single Content Key (CK) encrypts records
across all files in the SD. Without the filename component, two files sharing the same byte
offset would produce the same AES-GCM keystream — XORing their ciphertexts recovers the XOR
of their plaintexts, breaking confidentiality.

---

### The Invariant

> **The same `(filename, offset)` pair must never be used for two different plaintexts under
> the same CK.**

Violating this invariant is catastrophic: nonce reuse in AES-GCM allows an attacker to
recover plaintexts and forge authentication tags.

Two patterns are inherently safe:

- **Append-only**: each byte offset is written exactly once; later writes only extend the
  file at new offsets.
- **Atomic temp+rename with unique filename**: the final file is a single write; the temp
  file is written once and discarded after the rename succeeds. If the temp file name itself
  is unique (or if retries create a fresh temp), no offset collision is possible.

Any other pattern — in-place overwrite, seek-and-patch, rename to a previously-used path —
requires explicit analysis.

---

### File-by-File Analysis

#### CRDT Log Files (`.crdtlog`)

**Path**: `{SD}/{type}/{s1}/{s2}/{itemId}/logs/{profileId}.{instanceId}.{timestamp}.crdtlog`

**Write pattern**: Append-only.

- Header written once on file creation.
- Records appended sequentially; each record occupies a unique offset range.
- File is finalized with a termination sentinel and rotated at ~10 MB; the rotation
  produces a new file with a fresh timestamp in its name.

**Verdict**: ✅ **Safe** — append-only, never overwritten.

---

#### Compressed CRDT Logs (`.crdtlog.zst`)

**Path**: `{SD}/{type}/{s1}/{s2}/{itemId}/logs/{profileId}.{instanceId}.{timestamp}.crdtlog.zst`

**Write pattern**: Atomic temp+rename with unique filename.

- Created during log rotation by compressing the finalized `.crdtlog`.
- Written to a `.tmp` path, then atomically renamed to the final path.
- Filename contains a unique timestamp; no two compressed logs for the same instance share
  a name.

**Verdict**: ✅ **Safe** — unique filename, single write via temp+rename.

---

#### Snapshot Files (`.snapshot.zst`)

**Path**: `{SD}/{type}/{s1}/{s2}/{itemId}/snapshots/{profileId}.{instanceId}.{timestamp}.snapshot.zst`

**Write pattern**: Atomic temp+rename with unique filename.

- Full snapshot assembled in memory, compressed, written to `{path}.tmp`, atomically renamed.
- Filename contains a unique timestamp.

**Verdict**: ✅ **Safe** — unique filename, single write via temp+rename.

---

#### Legacy Uncompressed Snapshots (`.snapshot`) — PROHIBITED

**Path**: `{SD}/{type}/{s1}/{s2}/{itemId}/snapshots/{instanceId}_{timestamp}.snapshot`

**Write pattern**: In-place seek-and-patch (the old crash-safe protocol).

- File written with status byte `0x00` at offset 5.
- After fsync, status byte at offset 5 is overwritten with `0x01`.
- This deliberately writes two different plaintexts at the same `(filename, 5)` → **nonce
  reuse**.

**Current status**: This format is effectively deprecated. Desktop always constructs
`AppendLogManager` with a zstd compression function, which causes `SnapshotWriter` to take
the compressed path exclusively. iOS only ever writes `.snapshot.zst`. The legacy path in
`SnapshotWriter.write()` is dead code for all production callers.

**Constraint**: **The legacy `.snapshot` format must never be used in an encrypted SD.**
If the dead-code path is ever reactivated, it must first be converted to temp+rename before
encryption support can apply to it. The admin-cli `crdt-restore` command, which uses the
old write protocol, is explicitly excluded from encryption scope — admin tools operate on
SDs directly and are assumed to run in a context where the CK is available or the SD is
temporarily unencrypted.

---

#### Activity Log Files (`.log`)

**Path**: `{SD}/activity/{profileId}.{instanceId}.{timestamp}.log`

**Write pattern (append phase)**: Append-only. Each activity entry is a single
`appendFile` call; offsets are monotonically increasing.

**Verdict (append)**: ✅ **Safe**.

**Write pattern (compaction phase)**: Compaction is triggered at 100,000 entries. The
current implementation reads the log, deduplicates by `(itemType, itemId)`, keeps the most
recent 10,000 entries, writes to `{logPath}.compact.tmp`, and renames to the **original
log path**. This is unsafe for encryption:

- The rename target (`{profileId}.{instanceId}.{timestamp}.log`) is a previously-used
  filename. The compacted content at offset N differs from the original content at offset N
  — nonce reuse.
- If the app crashes during compaction and retries, the `.compact.tmp` content on the second
  attempt may differ from the first (the source log may have grown between attempts).

**Required mitigation**: When encryption is enabled, **compaction must create a new
timestamped log file** and delete the original, rather than renaming to the original path.
The new filename must differ from the original so all nonces are fresh:

```
// Required pattern:
newPath = `{profileId}.{instanceId}.{Date.now()}.log`
write compacted content to `{newPath}.compact.tmp`
rename `{newPath}.compact.tmp` → newPath
delete originalLogPath
```

This must be implemented before encryption is enabled on any SD that uses activity log
compaction.

---

#### Deletion Log Files (`.log`)

**Path**: `{SD}/deleted/{profileId}.{instanceId}.{timestamp}.log`

**Write pattern**: Append-only. One entry per deletion event.

**Verdict**: ✅ **Safe** — append-only, never overwritten.

---

#### Attachment Files

**Path**: `{SD}/{type}/{s1}/{s2}/{itemId}/media/{attachmentId}.{ext}`
and `{SD}/{type}/{s1}/{s2}/{itemId}/media/{attachmentId}.meta.json`

**Write pattern**: Write-once by attachment ID. Each attachment gets a newly generated
base32 ID; the filename is unique per attachment and never reused.

**Verdict**: ✅ **Safe** — write-once per unique path.

---

#### SD_ID

**Path**: `{SD}/SD_ID`

**Write pattern**: Written at SD initialization. A race condition guard in `sd-uuid.ts`
can trigger a second write if two processes initialize the same SD concurrently, but in
practice this file is written exactly once per SD lifetime. The content (a UUID) is stable
after initialization.

**Verdict**: ✅ **Safe in practice.** The current code is safe because double-writes are
rare and the race guard reads back the existing UUID before deciding whether to write.

**Required constraint**: The encryption implementation **must** use temp+rename for `SD_ID`
writes, making the write formally atomic and write-once:

```
write UUID to `SD_ID.tmp`
rename `SD_ID.tmp` → `SD_ID`
```

This eliminates any theoretical window where a crash between two writes under encryption
could produce a nonce collision.

---

#### SD_VERSION

**Path**: `{SD}/SD_VERSION`

**Write pattern**: Written once at SD structure initialization. Never updated during normal
operation (schema migrations produce a new SD or use a separate migration lock mechanism).

**Verdict**: ✅ **Safe** — single write per SD lifetime.

---

#### Migration Lock (`.migration-lock`)

**Path**: `{SD}/.migration-lock`

**Write pattern**: Created at migration start (JSON with timestamp), deleted at migration
completion. Single write per migration, file does not persist.

**Verdict**: ✅ **Safe** — written once and then deleted; no overwrite.

---

#### Profile Presence Files (`profiles/*.json`) — NOT YET IMPLEMENTED

**Path**: `{SD}/profiles/{profileId}.json`

**Planned write pattern**: Written on each SD attach; periodically updated with a "last
seen" timestamp. This is an in-place overwrite — the same path is rewritten with different
content on each update → **nonce reuse**.

**Status**: Not yet implemented. `getProfilePresenceFilePath()` is defined in
`sd-structure.ts` but no write code exists.

**Required constraint before implementation**: Profile presence files in an encrypted SD
must use one of the following patterns:

1. **Stored random nonce** (recommended for this use case): Encrypt the entire presence file
   as a single AES-GCM blob with a fresh 12-byte random nonce prepended. Since the file is
   small (~100 bytes) and written infrequently, the 12-byte overhead is negligible and the
   pattern is simple to implement correctly.

2. **Versioned filename**: Rename on every write (`{profileId}.v1.json` →
   `{profileId}.v2.json`). Fresh filename → fresh nonces for all offsets. Old version
   deleted after the write is verified. Requires monotonic versioning with crash recovery.

**Do not** use the offset-derived nonce scheme for profile presence files.

---

#### Key Files (`keys/{profileId}.key`)

**Path**: `{SD}/keys/{profileId}.key`

**Status**: Not yet implemented.

**Scope**: Key files are **explicitly out of scope** for this nonce analysis. They contain
the CK wrapped by the profile's KEK — they are the encryption infrastructure, not encrypted
content. They are intentionally visible to the cloud provider. See the Encryption at Rest
design note for the full envelope encryption design.

Key files will be rewritten on passphrase change. Their write pattern (temp+rename is
recommended for atomicity) is a correctness concern, not a nonce concern.

---

### Summary Table

| File / Path                   | Write Pattern                   | Nonce Safe? | Notes                                           |
| ----------------------------- | ------------------------------- | ----------- | ----------------------------------------------- |
| `logs/*.crdtlog`              | Append-only                     | ✅ Yes      |                                                 |
| `logs/*.crdtlog.zst`          | Atomic temp+rename, unique name | ✅ Yes      |                                                 |
| `snapshots/*.snapshot.zst`    | Atomic temp+rename, unique name | ✅ Yes      |                                                 |
| `snapshots/*.snapshot`        | In-place seek+write (legacy)    | ❌ No       | **Prohibited in encrypted SDs**                 |
| `activity/*.log` (append)     | Append-only                     | ✅ Yes      |                                                 |
| `activity/*.log` (compaction) | Rename to same path             | ❌ No       | **Compaction must use new timestamped file**    |
| `deleted/*.log`               | Append-only                     | ✅ Yes      |                                                 |
| `media/{id}.{ext}`            | Write-once per unique ID        | ✅ Yes      |                                                 |
| `media/{id}.meta.json`        | Write-once per unique ID        | ✅ Yes      |                                                 |
| `SD_ID`                       | Single write (safe in practice) | ✅ Yes\*    | \*Mandate temp+rename in implementation         |
| `SD_VERSION`                  | Single write                    | ✅ Yes      |                                                 |
| `.migration-lock`             | Create then delete              | ✅ Yes      |                                                 |
| `profiles/{id}.json`          | In-place overwrite (planned)    | ❌ No       | **Must use random nonce or versioned filename** |
| `keys/{id}.key`               | (planned; out of scope)         | N/A         | Not encrypted content                           |

---

### Implementation Checklist

Before enabling encryption on any SD, verify:

- [ ] Activity log compaction creates a new timestamped file and deletes the original
- [ ] `SD_ID` is written via temp+rename
- [ ] Profile presence files (when implemented) use stored random nonce or versioned filename
- [ ] Legacy `.snapshot` write path in `SnapshotWriter` is guarded against use in encrypted SDs
- [ ] Admin-cli tools that operate on SDs document their encryption assumptions
