---
status: active
date: 2026-12-20
tags: [storage, notifications, local-only, crdt-exception, sqlite, tasks, cli, sync]
---

# Local Notification Rules: A Deliberate CRDT Exception

## Context

gh#124 added desktop OS notifications for task state/type transitions: a user defines a
rule ("alert me when a task moves into state X" or "...from type A to type B"), scoped to
a project, and the app fires a native notification — with click-to-navigate — whenever a
task mutation matches it. Rules must not fire for the user's own UI edits (they already
know what they just did), must fire for CLI-driven and live-sync-driven mutations, and
fire for bulk catch-up/replay only when the rule opts in (`notifyOnCatchup`).

This is the second feature (after the gh#115 per-project board/view-mode preference) to
store something in SQLite that is never written to the shared Storage Directory and never
synced to other instances or devices. It establishes `notification_rules` as a second,
independent precedent alongside the "App-Local Profile Configuration" pattern described in
`Storage_Implementation_Tenets.md`, so this ADR exists to make that choice explicit, record
why it isn't a CRDT/activity-log-backed entity, and document how origin classification and
click-navigation were built on existing mechanisms instead of new ones.

## Decision

### `notification_rules` is a local-only SQLite table, not a CRDT entity

Schema (migrations v56–v57, `schema-repository.ts`): `id`, `project_id`, `name`,
`from_filter_json`, `to_filter_json` (nullable `TransitionFilter` JSON, reusing the
existing filter grammar — see `storage/task-crdt-structure.md` for the filterable task
shape), `notify_on_catchup`, `enabled`, `broken`, `created_at`, `updated_at`. It is read
and written only through `NotificationRuleRepository` (`database/notification-rule-repository.ts`),
a plain `DatabaseAdapter`-backed CRUD class with no CRDT document, no activity-log entry,
and no `object-creation-lifecycle.md` write sequence. A rule created on one instance is
invisible to every other instance and every other device signed into the same account.

This is intentional, for the same reason the App-Local Profile Configuration pattern in
`Storage_Implementation_Tenets.md` (tenet 3, the "CRDT exception") is: a notification rule
is a per-install UX preference ("tell _this machine_ when X happens"), not shared workspace
data. Two instances of the same user on the same project may reasonably want different
alerts — one unattended machine might want every catch-up event, a laptop the user is
actively using might want only live transitions. Syncing rules would force one person's
alerting preference onto every device they own, which is not what anyone asking for this
feature wants. The gh#115 view-mode preference made the identical argument for "which board
view is selected" being per-install rather than shared; no ADR documents that precedent
directly, but the design is the same: a `project_id`-scoped SQLite row, created and read
only on the instance that owns it, with no activity-log or CRDT participation at all.

**Consequence:** rules do not appear on a second instance after an initial sync, do not
survive a profile being recreated from a fresh clone of the Storage Directory, and are not
backed up by anything that backs up the SD. If cross-device rule sharing is ever requested,
it needs a new, explicit CRDT-backed design — it cannot be retrofitted onto this table.

### Origin classification reuses existing signals; no new CRDT-level origin tag

The evaluator's `NotificationOrigin` (`'ui' | 'cli' | 'sync' | 'catchup'`,
`services/notification-evaluator.ts`) is derived entirely from signals that already existed
for other reasons, rather than introducing a new origin concept into the CRDT layer:

- `'ui'` / `'cli'` come from the CLI server's existing `request.cliOriginated` flag
  (`cli-server/cli-server.ts`) — the same flag Phase 3 already used to distinguish an
  IPC-originated mutation from an HTTP-over-Unix-socket (CLI) one. Notifications never fire
  for `'ui'` (`NotificationEvaluator.evaluate` returns early) — the user already knows
  about changes they made themselves.
- `'sync'` / `'catchup'` come from `ActivitySync`'s `reloadItem` callback gaining an
  `isInitialSync` parameter, threaded from `pollAndReload`'s existing parameter of the same
  name into `sd-watcher-callbacks.ts`. No new CRDT `UpdateOrigin` value was added —
  `isInitialSync` already distinguished a bulk catch-up replay from a live incremental
  update for other purposes (see `storage/startup-sync-strategy.md`); this feature only
  reads a flag that sync already computes.

Keeping origin classification at the call-site level (CLI server, sync watcher) rather than
inside the CRDT document itself means a task's Y.Doc carries no notification-specific state,
and `evaluateTaskNotification`/`dispatchTaskNotifications`
(`services/notification-dispatch.ts`) are the only places that need to know about origin at
all — consistent with `architecture/data-flow.md`'s principle that the CRDT is the write
authority for task _content_, not for metadata about how a mutation was delivered.

### Dedup and delivery are evaluator/pipeline concerns, not storage concerns

`NotificationEvaluator` keeps an in-memory `lastEvaluated` signature cache
(`{origin, before, after}` per task) purely to avoid firing twice for one redundant CRDT
update event — this is request-level dedup, not persisted, and resets on restart by design.
`NotificationPipeline` (`services/notification-pipeline.ts`) coalesces a burst of matches
within a 5s window into at most one OS notification via `MatchCoalescingBuffer`, and wires
click-to-navigate to the pre-existing `openOrFocusProjectWindowForTask` IPC handler — no new
navigation mechanism was built for this feature.

### Orphan detection re-validates rather than reacting to a single event

`checkOrphanedRulesForProject` (`services/notification-rule-orphan-checker.ts`) marks a rule
`broken` by re-checking its `from`/`to` filter against the project's _current_
`getStates`/`getTypes` output, rather than reacting to a specific state/type-deletion event.
This is deliberate: a board state or type can be deleted via the desktop UI, the CLI, or
remote sync, and those three paths don't emit a consistent (or in some cases any) event a
listener could key off of. Re-validation against current config is the only approach that
catches all three origins uniformly. `notification-rule-orphan-watcher.ts` drives this
check on project-config-changing events and on startup; `broken` is persisted in
`notification_rules` itself (migration v57) so the settings UI can render it without
re-running the check.

## Alternatives Considered

**Sync notification rules via the CRDT/activity-log path, like tasks and projects.**
Rejected: this would mean every device a user owns receives the same alerts, defeating the
per-install "which machine should ping me" purpose of the feature, and would require a new
syncable entity type (`testing/sync-test-guardrails.md`'s 10-step checklist, multi-instance
tests, deletion-log handling) for a feature whose entire value is _not_ being shared state.

**Add a new CRDT-level `UpdateOrigin` enum value for "notification-relevant mutation".**
Rejected: origin (cli/ui/sync/catchup) is purely about _who delivered_ a mutation, which the
CLI server and sync watcher already know at the point they call `dispatchTaskNotifications`.
Pushing that knowledge into the CRDT document itself would couple task content to a
notification-specific concept the CRDT format has no other reason to represent.

## Consequences

- `notification_rules` joins the App-Local Profile Configuration pattern as a second
  precedent for "legitimately local-only SQLite, no CRDT, no activity log" — tenet 3 of
  `Storage_Implementation_Tenets.md` now has two concrete examples instead of one. A future
  feature proposing a new local-only table should look at both.
- Multi-instance e2e coverage for this feature (`e2e/notification-rule-multi-instance.spec.ts`)
  exists to prove the _origin distinction_ (sync vs. catchup, gated by `notifyOnCatchup`)
  across a cold instance restart — not to prove rule replication, since rules are never
  expected to replicate. See `testing/multi-instance.md` for the two-instance shared-SD
  pattern this test follows.
- Because rules are per-install, there is no migration path to move a user's rule set when
  they replace a machine; this is accepted as consistent with the feature's purpose, not
  treated as a gap to close.

## See Also

- `storage/Storage_Implementation_Tenets.md` — tenet 3, the CRDT exception / App-Local
  Profile Configuration pattern this ADR extends
- `storage/startup-sync-strategy.md` — cold-start vs. incremental sync, origin of the
  `isInitialSync` flag this feature reads
- `architecture/data-flow.md` — CRDT-as-write-authority principle that keeps origin
  classification out of the task document
- `testing/multi-instance.md` — two-instance shared-SD testing pattern used for this
  feature's sync/catchup origin coverage
