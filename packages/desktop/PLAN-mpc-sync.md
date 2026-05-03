# MPC Nearby Sync — Implementation Plan

Branch: `mpc-sync-transport-protocol`

## Background

NOTE-m99: Implement MPC local sync transport with correct security model.

- SD_IDs (not profile IDs) are the overlap key — only SDs whose keys match on both sides participate
- First connection: approval dialog on both devices (30s auto-decline)
- Subsequent connections: auto-approve based on trusted_peers DB record

---

## Phases

### Phase A: Shared Protocol Layer ✅

- `packages/shared/src/mpc/peer-sync-protocol.ts` — 7-step sync protocol via `PeerSyncDependencies` injection
- `packages/shared/src/mpc/mc-peer-sync-session.ts` — `PeerSyncSession` interface
- Tests: `peer-sync-protocol.test.ts`, `peer-sync-integration.test.ts`

### Phase B: Schema & DB Repositories ✅

- SCHEMA_VERSION bumped 48 → 49
- `trusted_peers` table — stores approved peer instanceId, deviceName, sharedSdKeys, approvedAt
- `peer_pending_updates` table — stores MPC-received CRDT updates until iCloud delivers SD files
- `TrustedPeersRepository` + `PeerPendingUpdatesRepository`
- iOS: matching schema migration in `DatabaseManager+Migrations.swift`
- Tests: migration-v49, trusted-peers-repository, peer-updates

### Phase C: Native macOS Addon ✅

- `packages/mpc-native/` — N-API addon wrapping MultipeerConnectivity
- `MCPeerSyncSession` wraps the native addon in `PeerSyncSession` interface

### Phase D: Desktop Integration ✅

- `MpcIpcHandler` — IPC bridge: startSync/stopSync/getTrustedPeers/removeTrustedPeer/approval
- `runSyncLoop` with mutableDeps pattern (localSdKeys refreshed each iteration)
- `NearbySyncSettings` React component — approval countdown dialog, trusted device list
- `SettingsDialog` — added "Nearby Sync" tab (Electron-only)
- Preload: `mpcApi` exposed via contextBridge
- `main/index.ts` — wires MpcIpcHandler at startup

### Phase E: View History Integration ✅

**E1 (desktop):** `peer_pending_updates` injected into history handlers:

- `handleGetTimeline` — appends synthetic `ActivitySession` from peer updates (before content filter)
- `handleReconstructAt` — applies peer updates within timestamp range after disk-log updates
- `handleGetFullStateAt` — same treatment
  **E2 (iOS):** No history view on iOS yet — deferred.

### Phase F: Admin CLI Diagnostics ✅

- `notecove sync status` — shows trusted devices + pending update groups
- `GET /cli/sync/status` route in `cli-server.ts`
- `getSyncStatus()` in `APIClient`
- **Bonus fix:** pre-existing `mcp-port.test.ts` failure due to missing `@hono/node-server` — fixed with Jest moduleNameMapper stub

### Phase G: Website Documentation 🔲

- Update `website/features/` with Nearby Sync feature entry (desktop-only)
- Document: SD overlap requirement, approval flow, trusted device management
- Landing page copy if warranted

---

## Key Design Decisions

| Decision                              | Rationale                                                                    |
| ------------------------------------- | ---------------------------------------------------------------------------- |
| SD key overlap (not profile)          | Profiles are device-local; SDs are the shared unit                           |
| Mutable deps pattern for localSdKeys  | Single object reference held by PeerSyncProtocol; mutate before each session |
| peer_pending_updates as bridge        | MPC delivers before iCloud; keep updates in DB until .crdtlog files arrive   |
| Synthetic ActivitySession for history | Shows peer edits in timeline even before iCloud sync completes               |
| GROUP BY in sync status endpoint      | Per-item summary is more useful than raw row dump for diagnostics            |
