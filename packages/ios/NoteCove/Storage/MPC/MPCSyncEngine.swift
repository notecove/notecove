import Foundation

// MARK: - MPCSyncEngine

/// Session state machine for one MPC sync session.
///
/// Both sides run the same machine concurrently. Protocol flow:
///   start() → handshake exchange → watermark exchange →
///   stateVectorRequest exchange → crdtData + deletionData → syncComplete
@MainActor
final class MPCSyncEngine {

    enum State: Equatable {
        case idle
        case awaitingHandshake
        case awaitingWatermarks
        case servingRequests
        case awaitingPeerComplete
        case done
        case failed(String)
    }

    let transport: any MPCTransport
    let storage: any MPCSyncStorage
    let instanceId: String
    let profileId: String

    private(set) var state: State = .idle
    private var hasSentSyncComplete = false
    private var receivedPeerSyncComplete = false

    static let protocolVersion = 1

    init(
        transport: any MPCTransport,
        storage: any MPCSyncStorage,
        instanceId: String,
        profileId: String
    ) {
        self.transport = transport
        self.storage = storage
        self.instanceId = instanceId
        self.profileId = profileId
        transport.delegate = self
    }

    func start() throws {
        state = .awaitingHandshake
        try transport.sendMessage(.handshake(
            instanceId: instanceId,
            profileId: profileId,
            protocolVersion: Self.protocolVersion
        ))
    }

    // MARK: - Private helpers

    private var isTerminalState: Bool {
        switch state {
        case .done, .failed: return true
        default: return false
        }
    }

    /// Called after serving peer's stateVectorRequest. Sends deletionData + syncComplete
    /// and transitions to awaitingPeerComplete (or done if peer already signalled complete).
    private func completeSending() {
        guard !hasSentSyncComplete else { return }
        hasSentSyncComplete = true
        try? transport.sendMessage(.deletionData(storage.allDeletions))
        try? transport.sendMessage(.syncComplete)
        if receivedPeerSyncComplete {
            state = .done
        } else {
            state = .awaitingPeerComplete
        }
    }
}

// MARK: - MPCTransportDelegate

extension MPCSyncEngine: MPCTransportDelegate {

    func transport(_ transport: any MPCTransport, didReceiveMessage message: MPCSyncMessage) {
        switch message {

        case .handshake(_, _, let version):
            guard case .awaitingHandshake = state else { return }
            guard version == Self.protocolVersion else {
                state = .failed("protocol version mismatch: expected \(Self.protocolVersion), got \(version)")
                return
            }
            state = .awaitingWatermarks
            try? transport.sendMessage(.watermarks(storage.myActivityWatermarks))
            let pg = storage.pollingGroupItems
            if !pg.isEmpty {
                try? transport.sendMessage(.pollingGroupItems(pg))
            }

        case .watermarks(let peerWatermarks):
            guard case .awaitingWatermarks = state else { return }
            state = .servingRequests
            let candidates = storage.candidateItems(forPeerWatermarks: peerWatermarks)
            let requests = candidates.map { StateVectorRequest(itemRef: $0, stateVector: Data()) }
            // Always send stateVectorRequest (even if empty) so peer knows we're done requesting.
            try? transport.sendMessage(.stateVectorRequest(requests))

        case .pollingGroupItems(let items):
            for item in items {
                if let data = storage.encodeDiff(for: item, remoteStateVector: Data()) {
                    try? transport.sendMessage(.crdtData(item, data))
                }
            }

        case .stateVectorRequest(let requests):
            for req in requests {
                if let data = storage.encodeDiff(for: req.itemRef, remoteStateVector: req.stateVector) {
                    try? transport.sendMessage(.crdtData(req.itemRef, data))
                }
            }
            completeSending()

        case .crdtData(let item, let data):
            storage.applyMPCUpdate(data, for: item)

        case .deletionData(let entries):
            storage.applyDeletions(entries)

        case .syncComplete:
            receivedPeerSyncComplete = true
            if hasSentSyncComplete {
                state = .done
            }
        }
    }

    func transport(_ transport: any MPCTransport, peerDidConnect _: String) {}

    func transport(_ transport: any MPCTransport, peerDidDisconnect peerId: String) {
        guard !isTerminalState else { return }
        state = .failed("peer disconnected: \(peerId)")
    }

    func transportDidFindNoPeers(_: any MPCTransport) {}
}
