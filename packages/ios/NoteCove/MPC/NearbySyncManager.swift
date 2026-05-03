import Foundation
import Combine
import UIKit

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
                    switch self.syncState {
                    case .discovering:
                        // Inbound connection — the other device invited us
                        self.cancelTimeout()
                        self.connectedPeerName = peerName
                        self.syncState = .connecting(peerName: peerName)
                        Task { await self.runSyncProtocol() }
                    case .connecting:
                        // We invited someone and they accepted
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
        guard let session = currentDiscovery else { return }
        let peerName = connectedPeerName

        let coordinator = PeerSyncCoordinator(deps: makeDependencies(peerName: peerName))
        let result = await coordinator.run(session: session)

        currentDiscovery = nil
        discoveredPeers = []

        switch result {
        case .success(let record):
            syncState = .done(peerName: record.peerHostname, itemsExchanged: record.itemsExchanged)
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
            getRecentItems: { _, _ in [] },
            getStateVector: { _, _ -> Data? in nil },
            computeMissingUpdates: { _, _, _ in [] },
            applyUpdate: { _ in },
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
                    case .syncing(let count):
                        self.syncState = .syncing(peerName: pn, candidateCount: count)
                    }
                }
            }
        )
    }

    private func localSdKeys() -> [String] {
        (try? DatabaseManager.shared.pool.read { db in
            try StorageDirRecord.fetchAll(db).compactMap(\.uuid)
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
        // Placeholder — will be implemented in Phase E when CRDT integration is ready
    }
}
