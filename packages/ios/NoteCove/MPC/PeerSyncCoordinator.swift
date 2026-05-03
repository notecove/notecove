import Foundation

private let activityLookbackMs: Int64 = 30 * 24 * 60 * 60 * 1000

/// Async message queue backed by a continuation list.
private actor MessageQueue {
    private var messages: [Data] = []
    private var waiters: [CheckedContinuation<Data, Never>] = []

    func push(_ data: Data) {
        if let waiter = waiters.first {
            waiters.removeFirst()
            waiter.resume(returning: data)
        } else {
            messages.append(data)
        }
    }

    func receive() async -> Data {
        if !messages.isEmpty {
            return messages.removeFirst()
        }
        return await withCheckedContinuation { continuation in
            waiters.append(continuation)
        }
    }
}

/// Transport-agnostic 7-step sync protocol — Swift mirror of TypeScript PeerSyncProtocol.
actor PeerSyncCoordinator {
    private let deps: PeerSyncDependencies
    private var recentSessions: [SyncSessionRecord] = []
    private let ringBufferCapacity = 5

    init(deps: PeerSyncDependencies) {
        self.deps = deps
    }

    func getRecentSessions() -> [SyncSessionRecord] { recentSessions }

    // MARK: - Run

    @discardableResult
    func run(session: any PeerSyncSession) async -> Result<SyncSessionRecord, Error> {
        defer { session.close() }
        let startedAt = Date()
        do {
            let record = try await runProtocol(session: session, startedAt: startedAt)
            return .success(record)
        } catch {
            return .failure(error)
        }
    }

    // MARK: - Protocol Steps

    private func runProtocol(session: any PeerSyncSession, startedAt: Date) async throws -> SyncSessionRecord {
        let queue = MessageQueue()
        session.onMessage { data in
            Task { await queue.push(data) }
        }

        deps.onProgress?(PeerSyncProgress.handshaking)

        // Step 1: Handshake (send simultaneously)
        let handshake = HandshakeMessage(
            type: .handshake,
            instanceId: deps.instanceId,
            hostname: deps.hostname,
            appVersion: deps.appVersion,
            sdKeys: deps.localSdKeys
        )
        try await session.sendMessage(PeerMessageEncoding.encode(handshake))

        // Receive peer handshake
        let peerHandshakeData = await queue.receive()
        let peerHandshake = try PeerMessageEncoding.decode(HandshakeMessage.self, from: peerHandshakeData)

        // Step 2: SD key intersection
        let sharedSdKeys = deps.localSdKeys.filter { peerHandshake.sdKeys.contains($0) }
        guard !sharedSdKeys.isEmpty else {
            throw PeerSyncError.noSharedSDs
        }

        // Step 3: Trust check + approval
        let existingPeer = try await deps.trustedPeers.findByInstanceId(peerHandshake.instanceId)
        let peerInfo = PeerInfo(
            instanceId: peerHandshake.instanceId,
            hostname: peerHandshake.hostname,
            sharedSdKeys: sharedSdKeys
        )

        let localApproved: Bool
        if existingPeer != nil {
            localApproved = true
        } else {
            localApproved = await deps.requestApproval(peerInfo)
        }

        let approvalMsg = ApprovalResponseMessage(type: .approvalResponse, approved: localApproved)
        try await session.sendMessage(PeerMessageEncoding.encode(approvalMsg))

        // Receive peer approval
        let peerApprovalData = await queue.receive()
        let peerApproval = try PeerMessageEncoding.decode(ApprovalResponseMessage.self, from: peerApprovalData)

        guard localApproved && peerApproval.approved else {
            throw PeerSyncError.declined
        }

        // Persist trust if newly approved
        if existingPeer == nil {
            let peer = TrustedPeer(
                instanceId: peerHandshake.instanceId,
                deviceName: peerHandshake.hostname,
                sharedSdKeys: sharedSdKeys,
                approvedAt: Int64(Date().timeIntervalSince1970 * 1000)
            )
            try await deps.trustedPeers.add(peer)
        }

        deps.onProgress?(PeerSyncProgress.exchangingLogs)

        // Step 4: Activity log exchange
        let sinceMs = Int64(Date().timeIntervalSince1970 * 1000) - activityLookbackMs
        let localItems = try await deps.getRecentItems(sharedSdKeys, sinceMs)

        for item in localItems {
            let entryMsg = ActivityEntryMessage(
                type: .activityEntry,
                itemType: item.itemType,
                itemId: item.itemId,
                lastModified: item.lastModified,
                sdKey: item.sdKey
            )
            try await session.sendMessage(PeerMessageEncoding.encode(entryMsg))
        }
        let endMsg = ActivityEndMessage(type: .activityEnd)
        try await session.sendMessage(PeerMessageEncoding.encode(endMsg))

        // Receive peer activity
        var peerItems: [ActivityItem] = []
        while true {
            let msgData = await queue.receive()
            let msgType = try PeerMessageEncoding.decodeType(from: msgData)
            if msgType == .activityEnd { break }
            guard msgType == .activityEntry else { throw PeerSyncError.unexpectedMessage }
            let entry = try PeerMessageEncoding.decode(ActivityEntryMessage.self, from: msgData)
            peerItems.append(ActivityItem(
                itemType: entry.itemType,
                itemId: entry.itemId,
                lastModified: entry.lastModified,
                sdKey: entry.sdKey
            ))
        }

        // Step 5: Candidate diff (items where either side is newer or only one side has it)
        var candidateMap: [String: (itemType: String, itemId: String)] = [:]
        let localMap = Dictionary(localItems.map { ($0.itemId, $0) }, uniquingKeysWith: { a, _ in a })
        let peerMap = Dictionary(peerItems.map { ($0.itemId, $0) }, uniquingKeysWith: { a, _ in a })

        for (itemId, peerItem) in peerMap {
            if let local = localMap[itemId] {
                if peerItem.lastModified > local.lastModified {
                    candidateMap[itemId] = (itemType: peerItem.itemType, itemId: itemId)
                }
            } else {
                candidateMap[itemId] = (itemType: peerItem.itemType, itemId: itemId)
            }
        }
        for (itemId, localItem) in localMap where peerMap[itemId] == nil {
            candidateMap[itemId] = (itemType: localItem.itemType, itemId: itemId)
        }

        deps.onProgress?(PeerSyncProgress.syncing(candidateCount: candidateMap.count))

        // Step 6: State vector exchange (send ours, receive theirs)
        for (_, candidate) in candidateMap {
            if let sv = try await deps.getStateVector(candidate.itemType, candidate.itemId) {
                let svMsg = StateVectorResponseMessage(
                    type: .stateVectorResponse,
                    itemType: candidate.itemType,
                    itemId: candidate.itemId,
                    stateVector: PeerMessageEncoding.base64Encode(sv)
                )
                try await session.sendMessage(PeerMessageEncoding.encode(svMsg))
            }
        }
        let svDoneMsg = StateVectorsDoneMessage(type: .stateVectorsDone)
        try await session.sendMessage(PeerMessageEncoding.encode(svDoneMsg))

        // Receive peer state vectors
        var peerStateVectors: [(itemType: String, itemId: String, sv: Data)] = []
        while true {
            let msgData = await queue.receive()
            let msgType = try PeerMessageEncoding.decodeType(from: msgData)
            if msgType == .stateVectorsDone { break }
            guard msgType == .stateVectorResponse else { throw PeerSyncError.unexpectedMessage }
            let svMsg = try PeerMessageEncoding.decode(StateVectorResponseMessage.self, from: msgData)
            let sv = try PeerMessageEncoding.base64Decode(svMsg.stateVector)
            peerStateVectors.append((itemType: svMsg.itemType, itemId: svMsg.itemId, sv: sv))
        }

        // Step 7: Missing update transfer
        // Send updates peer is missing
        for peerSV in peerStateVectors {
            let missingUpdates = try await deps.computeMissingUpdates(peerSV.itemType, peerSV.itemId, peerSV.sv)
            for update in missingUpdates {
                let updateMsg = UpdateDataMessage(
                    type: .updateData,
                    itemType: peerSV.itemType,
                    itemId: peerSV.itemId,
                    senderInstanceId: update.senderInstanceId,
                    senderSequence: update.senderSequence,
                    updateData: PeerMessageEncoding.base64Encode(update.updateData)
                )
                try await session.sendMessage(PeerMessageEncoding.encode(updateMsg))
            }
        }
        let completeMsg = SyncCompleteMessage(type: .syncComplete)
        try await session.sendMessage(PeerMessageEncoding.encode(completeMsg))

        // Receive updates we're missing + apply them
        var itemsExchanged = 0
        while true {
            let msgData = await queue.receive()
            let msgType = try PeerMessageEncoding.decodeType(from: msgData)
            if msgType == .syncComplete { break }
            guard msgType == .updateData else { throw PeerSyncError.unexpectedMessage }
            let updateMsg = try PeerMessageEncoding.decode(UpdateDataMessage.self, from: msgData)
            let updateData = try PeerMessageEncoding.base64Decode(updateMsg.updateData)
            let received = ReceivedUpdate(
                itemType: updateMsg.itemType,
                itemId: updateMsg.itemId,
                senderInstanceId: updateMsg.senderInstanceId,
                senderSequence: updateMsg.senderSequence,
                updateData: updateData
            )
            try await deps.applyUpdate(received)
            itemsExchanged += 1
        }

        // Record session in ring buffer
        let record = SyncSessionRecord(
            peerInstanceId: peerHandshake.instanceId,
            peerHostname: peerHandshake.hostname,
            startedAt: startedAt,
            completedAt: Date(),
            itemsExchanged: itemsExchanged
        )
        recentSessions.insert(record, at: 0)
        if recentSessions.count > ringBufferCapacity {
            recentSessions = Array(recentSessions.prefix(ringBufferCapacity))
        }
        deps.onSessionComplete?(record)
        return record
    }
}
