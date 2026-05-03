import Foundation
import Combine
import UIKit

/// Observable manager for nearby sync state.
/// Drives NearbySyncSettingsView and mediates between UI and PeerSyncCoordinator.
@MainActor
final class NearbySyncManager: ObservableObject {
    static let shared = NearbySyncManager()
    private init() {}

    @Published private(set) var isSyncing = false
    @Published private(set) var trustedPeers: [TrustedPeer] = []

    /// Emits PeerInfo when an approval dialog is needed.
    let approvalRequest = PassthroughSubject<PeerInfo, Never>()

    private var approvalContinuation: CheckedContinuation<Bool, Never>?
    private var currentSession: MCPeerSyncSession?

    // MARK: - Public API

    func startSync() {
        guard !isSyncing else { return }
        isSyncing = true
        Task { await beginSyncSession() }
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

    private func beginSyncSession() async {
        let deviceName = UIDevice.current.name
        let session = MCPeerSyncSession(displayName: deviceName)
        currentSession = session
        defer {
            currentSession = nil
            isSyncing = false
        }

        let coordinator = PeerSyncCoordinator(deps: makeDependencies())
        // Wait for a peer to connect, then run the protocol on that session
        await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
            session.startDiscovery { continuation.resume() }
        }
        await coordinator.run(session: session)
    }

    private func makeDependencies() -> PeerSyncDependencies {
        let instanceId = InstanceID.shared.id
        let hostname = UIDevice.current.name  // safe on @MainActor

        return PeerSyncDependencies(
            instanceId: instanceId,
            hostname: hostname,
            appVersion: Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "1.0",
            localSdKeys: localSdKeys(),
            trustedPeers: DatabaseTrustedPeersPort(),
            peerPendingUpdates: DatabasePeerPendingUpdatesPort(),
            getRecentItems: { sdKeys, sinceMs in
                // Placeholder — will be wired to ActivityLogger in Phase E
                []
            },
            getStateVector: { _, _ in nil },
            computeMissingUpdates: { _, _, _ in [] },
            applyUpdate: { _ in },
            requestApproval: { [weak self] info in
                guard let self else { return false }
                return await withCheckedContinuation { continuation in
                    Task { @MainActor [weak self] in
                        self?.approvalContinuation = continuation
                        self?.approvalRequest.send(info)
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
