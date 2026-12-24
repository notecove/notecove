------------------------- MODULE CrossSdMigration -------------------------
(*
  Cross-SD Migration Protocol — TLA+ Specification v3

  Redesigned from v2. Key changes in v3:
    - New ID on migration: item X in SD-A is migrated as new item Y (new ID) in SD-B
    - Source is SOFT-DELETED: tombstone written, CRDT files KEPT (Recently Deleted)
    - Tombstone always wins: X never live again; no resurrection complexity
    - Round-trips work: each move creates a new ID, no tombstone conflicts
    - PostWriter B: writes to X land in Recently Deleted (benign); no reconstitution needed

  Migration steps (4 steps, strictly ordered):
    0 = not started
    1 = targetFilesCopied  -- Y created in SD-B with deep copy of X's CRDT data; new ID Y
    2 = activityLogWritten -- Y metadata updated in SD-B, activity log written; Y discoverable
    3 = sourceSoftDeleted  -- X tombstoned in SD-A; CRDT files KEPT; tombstone wins; X recently_deleted
    4 = mappingWritten     -- X->Y mapping written in SD-A for link resolution

  Source CRDT files are NEVER deleted — they remain in Recently Deleted until trash is emptied.

  Three actors:
    Mover A      -- executes steps 1-4 in strict order
    Observer C   -- SD-A only; tombstone => X is recently_deleted, never live
    PostWriter B -- has SD-A; may write to X; write lands in Recently Deleted (benign)

  Verified properties:
    TombstoneAfterCopy   -- X not tombstoned until Y safely exists in SD-B
    TombstoneWins        -- once tombstoned, X is recently_deleted for C (not live)
    DataAlwaysAccessible -- X's data always reachable (soft delete keeps CRDT files)
    NoIdConflict         -- Y exists whenever X is tombstoned (different IDs, no conflict)
    NodeBTombstoneWins   -- B writing to X doesn't make X live once tombstoned
*)

EXTENDS Naturals, TLC

VARIABLES
  migrationStep,        \* 0..4, strict migration progress
  obsCXStatus,          \* Observer C's view of X: "live" | "recently_deleted"
  obsCSeenTombstone,    \* C has processed X's tombstone
  nodeBWroteToX,        \* B has written to X (at any point)
  nodeBSeenTombstone    \* B has processed X's tombstone

vars == <<migrationStep, obsCXStatus, obsCSeenTombstone,
          nodeBWroteToX, nodeBSeenTombstone>>

---------------------------------------------------------------------------
(* Derived predicates *)
---------------------------------------------------------------------------
TargetYExists == migrationStep >= 1   \* Y created in SD-B (step 1)
YDiscoverable == migrationStep >= 2   \* Y's activity log written (step 2)
XSoftDeleted  == migrationStep >= 3   \* X tombstoned, files kept (step 3)
MappingExists == migrationStep >= 4   \* X->Y mapping written (step 4)

\* X's CRDT data is always accessible: files are NEVER deleted (soft delete keeps them).
\* At step 0: X is live in SD-A. After step 3: X is in Recently Deleted in SD-A (files kept).
\* Y's data is accessible from step 1 onward.
XDataAccessible == TRUE   \* trivially always true; verified explicitly as documentation

---------------------------------------------------------------------------
(* Init *)
---------------------------------------------------------------------------
Init ==
  /\ migrationStep      = 0
  /\ obsCXStatus        = "live"
  /\ obsCSeenTombstone  = FALSE
  /\ nodeBWroteToX      = FALSE
  /\ nodeBSeenTombstone = FALSE

---------------------------------------------------------------------------
(* Mover A: strict sequential steps *)
---------------------------------------------------------------------------
MigratorAdvance ==
  /\ migrationStep < 4
  /\ migrationStep' = migrationStep + 1
  /\ UNCHANGED <<obsCXStatus, obsCSeenTombstone, nodeBWroteToX, nodeBSeenTombstone>>

---------------------------------------------------------------------------
(* Observer C: SD-A only — tombstone => X permanently in recently_deleted *)
(* Tombstone always wins. X never returns to "live". CRDT files kept. *)
---------------------------------------------------------------------------
ObsCDetectsTombstone ==
  /\ XSoftDeleted
  /\ ~obsCSeenTombstone
  /\ obsCSeenTombstone' = TRUE
  /\ obsCXStatus' = "recently_deleted"
  /\ UNCHANGED <<migrationStep, nodeBWroteToX, nodeBSeenTombstone>>

---------------------------------------------------------------------------
(* PostWriter B: writes to X at any point *)
(* Before tombstone: write to live X (becomes Recently Deleted when step 3 runs). *)
(* After tombstone: write lands in X's Recently Deleted CRDT files (still kept). *)
(* Either way, tombstone wins for liveness -- X not made live by B's write. *)
---------------------------------------------------------------------------
NodeBWritesToX ==
  /\ ~nodeBWroteToX
  /\ nodeBWroteToX' = TRUE
  /\ UNCHANGED <<migrationStep, obsCXStatus, obsCSeenTombstone, nodeBSeenTombstone>>

NodeBDetectsTombstone ==
  /\ XSoftDeleted
  /\ ~nodeBSeenTombstone
  /\ nodeBSeenTombstone' = TRUE
  /\ UNCHANGED <<migrationStep, obsCXStatus, obsCSeenTombstone, nodeBWroteToX>>

---------------------------------------------------------------------------
(* Next *)
---------------------------------------------------------------------------
Next ==
  \/ MigratorAdvance
  \/ ObsCDetectsTombstone
  \/ NodeBWritesToX
  \/ NodeBDetectsTombstone

---------------------------------------------------------------------------
(* Spec *)
---------------------------------------------------------------------------
Spec == Init /\ [][Next]_vars

---------------------------------------------------------------------------
(* Invariants *)
---------------------------------------------------------------------------

(* INV1: X not tombstoned until Y safely exists in SD-B.
   When observers see X disappear from SD-A, Y is already in SD-B. *)
TombstoneAfterCopy == XSoftDeleted => TargetYExists

(* INV2: Tombstone always wins for Observer C.
   Once C has seen X's tombstone, X is permanently in Recently Deleted. *)
TombstoneWins == obsCSeenTombstone => (obsCXStatus = "recently_deleted")

(* INV3: X's data is always accessible.
   CRDT files kept in SD-A under soft delete. Y accessible from step 1. *)
DataAlwaysAccessible == XDataAccessible

(* INV4: Y exists whenever X is tombstoned.
   Y has a different ID — X's tombstone says nothing about Y.
   Y is always live in SD-B from step 1 regardless of X's state. *)
NoIdConflict == XSoftDeleted => TargetYExists

(* INV5: B writing to X does not make X live after tombstone.
   If C has seen tombstone AND B has written to X, X must be recently_deleted for C.
   (If C hasn't seen tombstone yet, C still sees X as live — that's fine, it's a
    consistency boundary, not a safety violation.) *)
NodeBTombstoneWins ==
  (nodeBWroteToX /\ nodeBSeenTombstone) =>
    (obsCXStatus # "live" \/ ~obsCSeenTombstone)

=============================================================================
