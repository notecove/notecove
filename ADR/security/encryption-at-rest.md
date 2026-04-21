---
status: active
date: 2026-04-21
tags: [security, encryption, nonce, storage, crdt, aes-gcm, blake3]
---

# Encryption at Rest — Nonce Safety Audit

This ADR documents the write-pattern audit conducted before implementing encryption at rest.
It establishes which file types are safe under the planned nonce scheme, which require
mitigations, and what those mitigations must be. Implementors **must** read this before
touching any file encryption code.

---

## Nonce Scheme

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

## The Invariant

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

## File-by-File Analysis

### CRDT Log Files (`.crdtlog`)

**Path**: `{SD}/{type}/{s1}/{s2}/{itemId}/logs/{profileId}.{instanceId}.{timestamp}.crdtlog`

**Write pattern**: Append-only.

- Header written once on file creation.
- Records appended sequentially; each record occupies a unique offset range.
- File is finalized with a termination sentinel and rotated at ~10 MB; the rotation
  produces a new file with a fresh timestamp in its name.

**Verdict**: ✅ **Safe** — append-only, never overwritten.

---

### Compressed CRDT Logs (`.crdtlog.zst`)

**Path**: `{SD}/{type}/{s1}/{s2}/{itemId}/logs/{profileId}.{instanceId}.{timestamp}.crdtlog.zst`

**Write pattern**: Atomic temp+rename with unique filename.

- Created during log rotation by compressing the finalized `.crdtlog`.
- Written to a `.tmp` path, then atomically renamed to the final path.
- Filename contains a unique timestamp; no two compressed logs for the same instance share
  a name.

**Verdict**: ✅ **Safe** — unique filename, single write via temp+rename.

---

### Snapshot Files (`.snapshot.zst`)

**Path**: `{SD}/{type}/{s1}/{s2}/{itemId}/snapshots/{profileId}.{instanceId}.{timestamp}.snapshot.zst`

**Write pattern**: Atomic temp+rename with unique filename.

- Full snapshot assembled in memory, compressed, written to `{path}.tmp`, atomically renamed.
- Filename contains a unique timestamp.

**Verdict**: ✅ **Safe** — unique filename, single write via temp+rename.

---

### Legacy Uncompressed Snapshots (`.snapshot`) — PROHIBITED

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

### Activity Log Files (`.log`)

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

### Deletion Log Files (`.log`)

**Path**: `{SD}/deleted/{profileId}.{instanceId}.{timestamp}.log`

**Write pattern**: Append-only. One entry per deletion event.

**Verdict**: ✅ **Safe** — append-only, never overwritten.

---

### Attachment Files

**Path**: `{SD}/{type}/{s1}/{s2}/{itemId}/media/{attachmentId}.{ext}`
and `{SD}/{type}/{s1}/{s2}/{itemId}/media/{attachmentId}.meta.json`

**Write pattern**: Write-once by attachment ID. Each attachment gets a newly generated
base32 ID; the filename is unique per attachment and never reused.

**Verdict**: ✅ **Safe** — write-once per unique path.

---

### SD_ID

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

### SD_VERSION

**Path**: `{SD}/SD_VERSION`

**Write pattern**: Written once at SD structure initialization. Never updated during normal
operation (schema migrations produce a new SD or use a separate migration lock mechanism).

**Verdict**: ✅ **Safe** — single write per SD lifetime.

---

### Migration Lock (`.migration-lock`)

**Path**: `{SD}/.migration-lock`

**Write pattern**: Created at migration start (JSON with timestamp), deleted at migration
completion. Single write per migration, file does not persist.

**Verdict**: ✅ **Safe** — written once and then deleted; no overwrite.

---

### Profile Presence Files (`profiles/*.json`) — NOT YET IMPLEMENTED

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

### Key Files (`keys/{profileId}.key`)

**Path**: `{SD}/keys/{profileId}.key`

**Status**: Not yet implemented.

**Scope**: Key files are **explicitly out of scope** for this nonce analysis. They contain
the CK wrapped by the profile's KEK — they are the encryption infrastructure, not encrypted
content. They are intentionally visible to the cloud provider. See the Encryption at Rest
design note for the full envelope encryption design.

Key files will be rewritten on passphrase change. Their write pattern (temp+rename is
recommended for atomicity) is a correctness concern, not a nonce concern.

---

## Summary Table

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

## Implementation Checklist

Before enabling encryption on any SD, verify:

- [ ] Activity log compaction creates a new timestamped file and deletes the original
- [ ] `SD_ID` is written via temp+rename
- [ ] Profile presence files (when implemented) use stored random nonce or versioned filename
- [ ] Legacy `.snapshot` write path in `SnapshotWriter` is guarded against use in encrypted SDs
- [ ] Admin-cli tools that operate on SDs document their encryption assumptions
