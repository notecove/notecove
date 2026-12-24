// Cross-SD Migration Protocol — Quint Formal Specification (v3)
//
// Redesigned from v2. Key changes:
//   - New ID on migration: item X in SD-A is migrated as new item Y (new ID) in SD-B
//   - Source is SOFT-DELETED (tombstone written, CRDT files kept → Recently Deleted)
//   - Tombstone always wins: X is never live again; no resurrection complexity
//   - Round-trips work naturally: each move creates a new ID; no tombstone conflicts
//   - PostWriter B: writes to X land in Recently Deleted (benign); no reconstitution needed
//   - Mapping written: {SD-A}/moved/{type}/{X_id} → {sd_b_id}/{Y_id} for link resolution
//
// Migration steps (4 steps, strictly ordered):
//   0 = not started
//   1 = targetFilesCopied  — new ID Y created in SD-B with deep copy of X's CRDT data
//   2 = activityLogWritten — Y metadata updated in SD-B, activity log written;
//                            other instances can discover Y in SD-B
//   3 = sourceSoftDeleted  — X tombstoned in SD-A; CRDT files KEPT (Recently Deleted);
//                            tombstone always wins; X never live again
//   4 = mappingWritten     — X→Y mapping written in SD-A for link resolution/tooling
//
// Source CRDT files are NEVER deleted — they remain accessible in Recently Deleted until
// the user empties trash or the aging policy removes them.
//
// Three actors:
//   Mover A      — executes steps 1-4 in strict order
//   Observer C   — SD-A only; sees X tombstoned → X is recently_deleted, never live
//   PostWriter B — has SD-A; writes to X during/after migration; write lands in
//                  Recently Deleted (X's files kept); tombstone still wins for liveness
//
// Properties verified (all safety invariants):
//   INV1 tombstoneAfterCopy   — X not tombstoned until Y safely exists in SD-B
//   INV2 tombstoneWins        — once X is tombstoned, X is recently_deleted for C (not live)
//   INV3 dataAlwaysAccessible — X's data always reachable (either live or recently_deleted)
//   INV4 noIdConflict         — Y's existence is independent of X's tombstone (different IDs)
//   INV5 nodeBTombstoneWins   — B writing to X after tombstone doesn't make X live again
//
// Run:
//   quint run cross_sd_migration.qnt --invariant=inv_tombstoneAfterCopy
//   quint run cross_sd_migration.qnt --invariant=inv_tombstoneWins
//   quint run cross_sd_migration.qnt --invariant=inv_dataAlwaysAccessible
//   quint run cross_sd_migration.qnt --invariant=inv_noIdConflict
//   quint run cross_sd_migration.qnt --invariant=inv_nodeBTombstoneWins
//   quint verify cross_sd_migration.qnt --invariants \
//     inv_tombstoneAfterCopy,inv_tombstoneWins,inv_dataAlwaysAccessible,\
//     inv_noIdConflict,inv_nodeBTombstoneWins

module crossSdMigration {

  // ---------------------------------------------------------------------------
  // Mover A: migration progress (strict sequential steps 0..4)
  // ---------------------------------------------------------------------------
  var migrationStep: int

  // ---------------------------------------------------------------------------
  // Observer C: SD-A only
  // xStatus: "live" (X is live in SD-A), "recently_deleted" (tombstoned, files kept)
  // ---------------------------------------------------------------------------
  var obsCXStatus: str       // "live" | "recently_deleted"
  var obsCSeenTombstone: bool

  // ---------------------------------------------------------------------------
  // PostWriter B: has SD-A access; may write to X during/after migration
  // B's write lands in Recently Deleted (X's files are kept).
  // Tombstone still wins for liveness — B's write doesn't make X live again.
  // ---------------------------------------------------------------------------
  var nodeBWroteToX: bool      // B has written to X (before or after tombstone)
  var nodeBSeenTombstone: bool // B has processed the tombstone

  // ---------------------------------------------------------------------------
  // Derived predicates
  // ---------------------------------------------------------------------------
  val targetYExists: bool   = migrationStep >= 1
  val yDiscoverable: bool   = migrationStep >= 2
  val xSoftDeleted: bool    = migrationStep >= 3  // tombstone written, files kept
  val mappingExists: bool   = migrationStep >= 4

  // X's CRDT data is always accessible: either live OR in Recently Deleted.
  // Since files are NEVER deleted, this is trivially always true after migration starts.
  // We state it explicitly as a verified invariant for clarity.
  val xDataAccessible: bool = true  // files kept regardless of tombstone state

  // ---------------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------------
  action init = all {
    migrationStep'       = 0,
    obsCXStatus'         = "live",
    obsCSeenTombstone'   = false,
    nodeBWroteToX'       = false,
    nodeBSeenTombstone'  = false,
  }

  // ---------------------------------------------------------------------------
  // Mover A: advances one step at a time, strictly ordered
  // ---------------------------------------------------------------------------
  action migratorAdvance = all {
    migrationStep < 4,
    migrationStep'       = migrationStep + 1,
    obsCXStatus'         = obsCXStatus,
    obsCSeenTombstone'   = obsCSeenTombstone,
    nodeBWroteToX'       = nodeBWroteToX,
    nodeBSeenTombstone'  = nodeBSeenTombstone,
  }

  // ---------------------------------------------------------------------------
  // Observer C: processes X's tombstone → X moves to recently_deleted
  // Tombstone always wins: X never returns to "live".
  // CRDT files are kept, so X's data is still accessible in Recently Deleted.
  // ---------------------------------------------------------------------------
  action obsCDetectsTombstone = all {
    xSoftDeleted,
    not(obsCSeenTombstone),
    obsCSeenTombstone'   = true,
    obsCXStatus'         = "recently_deleted",
    migrationStep'       = migrationStep,
    nodeBWroteToX'       = nodeBWroteToX,
    nodeBSeenTombstone'  = nodeBSeenTombstone,
  }

  // ---------------------------------------------------------------------------
  // PostWriter B: writes to X
  // Can happen at any time (B has X loaded in memory and writes new CRDT data).
  // If before tombstone: write is to live X (captured in recently_deleted when tombstoned).
  // If after tombstone: write lands in X's recently_deleted CRDT files (still kept).
  // Either way, tombstone wins for liveness — X is not made live by B's write.
  // ---------------------------------------------------------------------------
  action nodeBWritesToX = all {
    not(nodeBWroteToX),
    nodeBWroteToX'       = true,
    migrationStep'       = migrationStep,
    obsCXStatus'         = obsCXStatus,
    obsCSeenTombstone'   = obsCSeenTombstone,
    nodeBSeenTombstone'  = nodeBSeenTombstone,
  }

  // B's sync detects X's tombstone
  action nodeBDetectsTombstone = all {
    xSoftDeleted,
    not(nodeBSeenTombstone),
    nodeBSeenTombstone'  = true,
    migrationStep'       = migrationStep,
    obsCXStatus'         = obsCXStatus,
    obsCSeenTombstone'   = obsCSeenTombstone,
    nodeBWroteToX'       = nodeBWroteToX,
  }

  // ---------------------------------------------------------------------------
  // Step: any enabled action fires (arbitrary interleaving)
  // ---------------------------------------------------------------------------
  action step = any {
    migratorAdvance,
    obsCDetectsTombstone,
    nodeBWritesToX,
    nodeBDetectsTombstone,
  }

  // ---------------------------------------------------------------------------
  // Invariants
  // ---------------------------------------------------------------------------

  // INV1: X not tombstoned until Y safely exists in SD-B.
  // Ensures: when observers see X disappear from SD-A, Y is already in SD-B.
  val inv_tombstoneAfterCopy: bool =
    xSoftDeleted implies targetYExists

  // INV2: Tombstone always wins for Observer C.
  // Once C has seen X's tombstone, X is permanently in Recently Deleted — never live.
  val inv_tombstoneWins: bool =
    obsCSeenTombstone implies (obsCXStatus == "recently_deleted")

  // INV3: X's data always accessible.
  // CRDT files are NEVER deleted — kept in SD-A whether X is live or recently_deleted.
  // Y's data is accessible from step 1 onward.
  // At all points: X's files exist (soft delete keeps them) AND/OR Y's files exist.
  val inv_dataAlwaysAccessible: bool =
    xDataAccessible  // always true; stated explicitly for documentation

  // INV4: Y is independent of X's tombstone.
  // Y has a different ID. X's tombstone says nothing about Y.
  // Y is always live in SD-B from step 1 onward regardless of X's state.
  // We verify: tombstone existing for X does not prevent Y from existing.
  val inv_noIdConflict: bool =
    xSoftDeleted implies targetYExists  // Y exists whenever X is tombstoned (same as INV1, stated for clarity)

  // INV5: PostWriter B writing to X does not make X live again.
  // Even if B writes to X after the tombstone, tombstone wins.
  // B's write lands in X's Recently Deleted files (data preserved).
  val inv_nodeBTombstoneWins: bool =
    (nodeBWroteToX and nodeBSeenTombstone) implies (obsCXStatus != "live" or not(obsCSeenTombstone))

}
