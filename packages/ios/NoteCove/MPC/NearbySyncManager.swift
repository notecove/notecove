import Foundation
import Combine
import UIKit
import GRDB

/// Observable manager for nearby sync state.
/// Drives NearbySyncSettingsView and mediates between UI and PeerSyncCoordinator.
@MainActor
final class NearbySyncManager: ObservableObject {
    static let shared = NearbySyncManager()

    @Published private(set) var syncState: NearbySyncState = .idle
    @Published private(set) var discoveredPeers: [DiscoveredPeer] = []
    @Published private(set) var trustedPeers: [TrustedPeer] = []

    /// True while a sync session is active (any state other than idle, done, or failed).
    var isSyncing: Bool {
        switch syncState {
        case .idle, .done, .failed: return false
        default: return true
        }
    }

    /// Emits PeerInfo when an approval dialog is needed.
    let approvalRequest = PassthroughSubject<PeerInfo, Never>()

    private var approvalContinuation: CheckedContinuation<Bool, Never>?
    private var currentDiscovery: (any PeerDiscoverySession)?
    private var connectedPeerName: String = ""
    private var timeoutTask: Task<Void, Never>?
    private var isProtocolRunning = false
    private let discoveryTimeout: Duration
    private let makeDiscoverySession: @MainActor (String) -> any PeerDiscoverySession

    // MARK: - Init

    private init() {
        self.discoveryTimeout = .seconds(15)
        self.makeDiscoverySession = { displayName in MCPeerSyncSession(displayName: displayName) }
    }

    /// Internal init for unit testing — allows injecting a mock discovery session.
    init(
        makeDiscoverySession: @escaping @MainActor (String) -> any PeerDiscoverySession,
        discoveryTimeout: Duration = .seconds(15)
    ) {
        self.makeDiscoverySession = makeDiscoverySession
        self.discoveryTimeout = discoveryTimeout
    }

    // MARK: - Public API

    func startDiscovery() {
        guard case .idle = syncState else { return }
        syncState = .discovering
        discoveredPeers = []

        let deviceName = UIDevice.current.name
        let session = makeDiscoverySession(deviceName)
        currentDiscovery = session

        session.startBrowsing(
            onPeerFound: { [weak self] peer in
                Task { @MainActor [weak self] in
                    guard let self else { return }
                    if self.discoveredPeers.isEmpty {
                        self.cancelTimeout()
                    }
                    if !self.discoveredPeers.contains(where: { $0.id == peer.id }) {
                        self.discoveredPeers.append(peer)
                    }
                }
            },
            onPeerLost: { [weak self] peerId in
                Task { @MainActor [weak self] in
                    self?.discoveredPeers.removeAll { $0.id == peerId }
                }
            },
            onConnected: { [weak self] peerName in
                Task { @MainActor [weak self] in
                    guard let self else { return }
                    guard !self.isProtocolRunning else {
                        // A second connection arrived while a protocol session is already running.
                        // Close the session to give the remote peer a clean disconnect signal —
                        // mixing a new peer's messages into the active MessageQueue would corrupt
                        // the protocol. Both sides can retry after disconnect.
                        self.currentDiscovery?.close()
                        self.currentDiscovery = nil
                        return
                    }
                    switch self.syncState {
                    case .discovering:
                        // Inbound connection — the other device invited us
                        self.cancelTimeout()
                        self.connectedPeerName = peerName
                        self.syncState = .connecting(peerName: peerName)
                        self.isProtocolRunning = true
                        Task { await self.runSyncProtocol() }
                    case .connecting:
                        // We invited someone and they accepted
                        self.isProtocolRunning = true
                        Task { await self.runSyncProtocol() }
                    default:
                        break
                    }
                }
            }
        )

        startTimeout()
    }

    func invitePeer(_ peer: DiscoveredPeer) {
        guard case .discovering = syncState else { return }
        cancelTimeout()
        connectedPeerName = peer.displayName
        syncState = .connecting(peerName: peer.displayName)
        currentDiscovery?.invitePeer(id: peer.id)
        // runSyncProtocol() is called from onConnected when the connection is established
    }

    func stopDiscovery() {
        cancelTimeout()
        currentDiscovery?.stopBrowsing()
        currentDiscovery?.close()
        currentDiscovery = nil
        discoveredPeers = []
        syncState = .idle
    }

    func resolveApproval(_ approved: Bool) {
        approvalContinuation?.resume(returning: approved)
        approvalContinuation = nil
    }

    func loadTrustedPeers() {
        Task {
            let records = (try? DatabaseManager.shared.fetchAllTrustedPeers()) ?? []
            let peers = records.compactMap { r -> TrustedPeer? in
                guard let keys = try? JSONDecoder().decode([String].self, from: Data(r.sharedSdKeys.utf8)) else { return nil }
                return TrustedPeer(instanceId: r.instanceId, deviceName: r.deviceName, sharedSdKeys: keys, approvedAt: r.approvedAt)
            }
            await MainActor.run { trustedPeers = peers }
        }
    }

    func removeTrustedPeers(at offsets: IndexSet) {
        let toRemove = offsets.map { trustedPeers[$0] }
        trustedPeers.remove(atOffsets: offsets)
        Task {
            for peer in toRemove {
                try? DatabaseManager.shared.deleteTrustedPeer(instanceId: peer.instanceId)
            }
        }
    }

    // MARK: - Private

    private func runSyncProtocol() async {
        defer { isProtocolRunning = false }
        guard let session = currentDiscovery else { return }
        let peerName = connectedPeerName

        let coordinator = PeerSyncCoordinator(deps: makeDependencies(peerName: peerName))
        let result = await coordinator.run(session: session)

        currentDiscovery = nil
        discoveredPeers = []

        switch result {
        case .success(let record):
            syncState = .done(peerName: record.peerHostname, itemsExchanged: record.itemsExchanged)
            Task {
                await BackgroundSyncService.shared.applyAllPeerPendingUpdates()
            }
        case .failure(let error):
            if case .awaitingApproval = syncState {
                // User was shown approval — error means declined or interrupted during approval
            }
            syncState = .failed(mapSyncError(error))
        }
    }

    private func makeDependencies(peerName: String) -> PeerSyncDependencies {
        let instanceId = InstanceID.shared.id
        let hostname = UIDevice.current.name

        return PeerSyncDependencies(
            instanceId: instanceId,
            hostname: hostname,
            appVersion: Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "1.0",
            localSdKeys: localSdKeys(),
            trustedPeers: DatabaseTrustedPeersPort(),
            peerPendingUpdates: DatabasePeerPendingUpdatesPort(),
            getRecentItems: { sdKeys, _ in
                // Full catalog — no time filter
                let pool = await MainActor.run { DatabaseManager.shared.pool }
                return (try? await pool.read { db in
                    let placeholders = sdKeys.map { _ in "?" }.joined(separator: ", ")
                    let rows = try Row.fetchAll(db, sql: """
                        SELECT n.id, n.sd_id, n.modified,
                               CASE WHEN t.note_id IS NOT NULL THEN 1 ELSE 0 END AS is_task
                        FROM notes n
                        LEFT JOIN tasks t ON t.note_id = n.id
                        WHERE n.sd_id IN (\(placeholders))
                          AND n.deleted = 0
                        ORDER BY n.modified DESC
                    """, arguments: StatementArguments(sdKeys))
                    return rows.map { row in
                        ActivityItem(
                            itemType: (row["is_task"] as Int64?) == 1 ? "task" : "note",
                            itemId: row["id"],
                            lastModified: row["modified"],
                            sdKey: row["sd_id"]
                        )
                    }
                }) ?? []
            },
            getStateVector: { itemType, itemId in
                guard itemType == "note" || itemType == "task" else { return nil }
                let pool = await MainActor.run { DatabaseManager.shared.pool }
                guard let sdId = try? await pool.read({ db in
                    try String.fetchOne(db, sql: "SELECT sd_id FROM notes WHERE id = ?", arguments: [itemId])
                }) else { return nil }
                guard let sdURL = await CRDTManager.shared.resolveSDURL(sdId: sdId) else { return nil }
                guard (try? await CRDTManager.shared.loadNoteWithCaching(noteId: itemId, sdURL: sdURL, sdId: sdId)) != nil else {
                    return nil
                }
                let svBase64 = await CRDTManager.shared.getNoteStateVector(noteId: itemId)
                await CRDTManager.shared.closeNote(noteId: itemId)
                guard let svBase64 = svBase64, let svData = Data(base64Encoded: svBase64) else { return nil }
                return svData
            },
            computeMissingUpdates: { itemType, itemId, remoteStateVector in
                guard itemType == "note" || itemType == "task" else { return [] }
                let pool = await MainActor.run { DatabaseManager.shared.pool }
                guard let sdId = try? await pool.read({ db in
                    try String.fetchOne(db, sql: "SELECT sd_id FROM notes WHERE id = ?", arguments: [itemId])
                }) else { return [] }
                guard let sdURL = await CRDTManager.shared.resolveSDURL(sdId: sdId) else { return [] }
                guard (try? await CRDTManager.shared.loadNoteWithCaching(noteId: itemId, sdURL: sdURL, sdId: sdId)) != nil else {
                    return []
                }
                let remoteSVBase64 = remoteStateVector.base64EncodedString()
                let missingBase64 = await CRDTManager.shared.getMissingNoteUpdates(noteId: itemId, remoteStateVectorBase64: remoteSVBase64)
                let vcJson = await CRDTManager.shared.getVectorClock(noteId: itemId)
                await CRDTManager.shared.closeNote(noteId: itemId)
                guard let missingBase64 = missingBase64,
                      let missingData = Data(base64Encoded: missingBase64),
                      missingData.count > 2 else { return [] }
                let senderSeq: Int64
                if let vcJson,
                   let vcData = vcJson.data(using: .utf8),
                   let parsed = try? JSONDecoder().decode([String: VectorClockEntry].self, from: vcData),
                   let entry = parsed[instanceId] {
                    senderSeq = Int64(entry.sequence)
                } else {
                    senderSeq = 0
                }
                return [MissingUpdate(senderInstanceId: instanceId, senderSequence: senderSeq, updateData: missingData)]
            },
            applyUpdate: { update in
                guard update.itemType == "note" || update.itemType == "task" else { return }
                let record = PeerPendingUpdateRecord(
                    id: Base32IdGenerator.generate(),
                    itemId: update.itemId,
                    itemType: update.itemType,
                    senderInstanceId: update.senderInstanceId,
                    senderSequence: update.senderSequence,
                    updateData: update.updateData,
                    receivedAt: Int64(Date().timeIntervalSince1970 * 1000)
                )
                try? await MainActor.run { try DatabaseManager.shared.insertPeerPendingUpdate(record: record) }
                // If the note is currently open in the bridge, apply immediately
                if await CRDTManager.shared.isNoteOpen(noteId: update.itemId) {
                    let updateBase64 = update.updateData.base64EncodedString()
                    await CRDTManager.shared.applyNoteUpdateToBridge(noteId: update.itemId, updateBase64: updateBase64)
                }
            },
            getCatalogRecords: { sdKeys in
                try await DatabaseManager.shared.getCatalogRecords(sdKeys: sdKeys)
            },
            upsertRecord: { record in
                try await DatabaseManager.shared.upsertPeerCatalogRecord(record)
            },
            requestApproval: { [weak self] (info: PeerInfo) async -> Bool in
                guard let self else { return false }
                return await withCheckedContinuation { continuation in
                    Task { @MainActor [weak self] in
                        guard let self else { return }
                        self.approvalContinuation = continuation
                        self.syncState = .awaitingApproval(peerName: info.hostname)
                        self.approvalRequest.send(info)
                    }
                }
            },
            onProgress: { [weak self] (progress: PeerSyncProgress) in
                Task { @MainActor [weak self] in
                    guard let self else { return }
                    let pn = self.connectedPeerName
                    switch progress {
                    case .handshaking:
                        self.syncState = .handshaking(peerName: pn)
                    case .exchangingLogs:
                        self.syncState = .exchangingLogs(peerName: pn)
                    case .syncing(let count, let current):
                        self.syncState = .syncing(peerName: pn, candidateCount: count, current: current)
                    case .computing(let current, let total):
                        self.syncState = .computing(peerName: pn, current: current, total: total)
                    }
                }
            }
        )
    }

    private func localSdKeys() -> [String] {
        guard let pool = DatabaseManager.shared.dbPool else { return [] }
        return (try? pool.read { db in
            try StorageDirRecord.fetchAll(db).map(\.id)
        }) ?? []
    }

    private func startTimeout() {
        let timeout = discoveryTimeout
        timeoutTask = Task { [weak self] in
            try? await Task.sleep(for: timeout)
            guard !Task.isCancelled else { return }
            await MainActor.run { [weak self] in
                guard let self, case .discovering = self.syncState else { return }
                self.syncState = .failed(.noPeersFound)
                self.currentDiscovery?.stopBrowsing()
                self.currentDiscovery?.close()
                self.currentDiscovery = nil
            }
        }
    }

    private func cancelTimeout() {
        timeoutTask?.cancel()
        timeoutTask = nil
    }

    private func mapSyncError(_ error: Error) -> SyncError {
        switch error {
        case PeerSyncError.declined: return .declined
        case PeerSyncError.noSharedSDs: return .noSharedStorages
        case PeerSyncError.sessionClosed, PeerSyncError.timeout: return .interrupted
        default: return .unknown
        }
    }
}

// MARK: - Database Port Adapters

private struct DatabaseTrustedPeersPort: TrustedPeersPort {
    func findByInstanceId(_ instanceId: String) async throws -> TrustedPeer? {
        guard let record = try await DatabaseManager.shared.fetchTrustedPeer(instanceId: instanceId) else { return nil }
        let keys = (try? JSONDecoder().decode([String].self, from: Data(record.sharedSdKeys.utf8))) ?? []
        return TrustedPeer(instanceId: record.instanceId, deviceName: record.deviceName, sharedSdKeys: keys, approvedAt: record.approvedAt)
    }

    func add(_ peer: TrustedPeer) async throws {
        try await DatabaseManager.shared.upsertTrustedPeer(
            instanceId: peer.instanceId,
            deviceName: peer.deviceName,
            sharedSdKeys: peer.sharedSdKeys,
            approvedAt: peer.approvedAt
        )
    }
}

private struct DatabasePeerPendingUpdatesPort: PeerPendingUpdatesPort {
    func insert(_ update: ReceivedUpdate) async throws {
        let record = PeerPendingUpdateRecord(
            id: Base32IdGenerator.generate(),
            itemId: update.itemId,
            itemType: update.itemType,
            senderInstanceId: update.senderInstanceId,
            senderSequence: update.senderSequence,
            updateData: update.updateData,
            receivedAt: Int64(Date().timeIntervalSince1970 * 1000)
        )
        try await MainActor.run { try DatabaseManager.shared.insertPeerPendingUpdate(record: record) }
    }
}
