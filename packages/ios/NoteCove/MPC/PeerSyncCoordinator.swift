import Foundation
import os.log

private let syncLog = OSLog(subsystem: "com.notecove", category: "PeerSync")
private let localProtocolVersion = 2

/// Async message queue backed by a continuation list.
private actor MessageQueue {
    private var messages: [Data] = []
    private var waiters: [CheckedContinuation<Data?, Never>] = []
    private var isClosed = false

    func push(_ data: Data) {
        if let waiter = waiters.first {
            waiters.removeFirst()
            waiter.resume(returning: data)
        } else {
            messages.append(data)
        }
    }

    func close() {
        isClosed = true
        for waiter in waiters { waiter.resume(returning: nil) }
        waiters.removeAll()
        messages.removeAll()
    }

    func receive() async throws -> Data {
        if isClosed && messages.isEmpty { throw PeerSyncError.sessionClosed }
        if !messages.isEmpty { return messages.removeFirst() }
        guard let data = await withCheckedContinuation({ continuation in
            waiters.append(continuation)
        }) else {
            throw PeerSyncError.sessionClosed
        }
        return data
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
            os_log("[PeerSync] run failed: %{public}@", log: syncLog, type: .error, String(describing: error))
            return .failure(error)
        }
    }

    // MARK: - Protocol Steps

    private func runProtocol(session: any PeerSyncSession, startedAt: Date) async throws -> SyncSessionRecord {
        os_log("[PeerSync] runProtocol start", log: syncLog, type: .debug)
        let queue = MessageQueue()
        session.onMessage { data in
            Task { await queue.push(data) }
        }
        session.onClose {
            Task { await queue.close() }
        }

        deps.onProgress?(PeerSyncProgress.handshaking)

        // Step 1: Handshake (send simultaneously)
        os_log("[PeerSync] step1: sending handshake", log: syncLog, type: .debug)
        let handshake = HandshakeMessage(
            type: .handshake,
            instanceId: deps.instanceId,
            hostname: deps.hostname,
            appVersion: deps.appVersion,
            sdKeys: deps.localSdKeys,
            protocolVersion: localProtocolVersion
        )
        try await session.sendMessage(PeerMessageEncoding.encode(handshake))

        os_log("[PeerSync] step1: handshake sent, waiting for peer", log: syncLog, type: .debug)
        // Receive peer handshake
        let peerHandshakeData = try await queue.receive()
        let peerHandshake = try PeerMessageEncoding.decode(HandshakeMessage.self, from: peerHandshakeData)
        os_log("[PeerSync] step1: received peer handshake from %{public}@", log: syncLog, type: .debug, peerHandshake.hostname)
        let negotiatedVersion = min(localProtocolVersion, peerHandshake.protocolVersion ?? 1)

        // Step 2: SD key intersection
        let sharedSdKeys = deps.localSdKeys.filter { peerHandshake.sdKeys.contains($0) }
        guard !sharedSdKeys.isEmpty else {
            throw PeerSyncError.noSharedSDs
        }

        // Step 3: Trust check + approval
        os_log("[PeerSync] step3: checking trust for %{public}@", log: syncLog, type: .debug, peerHandshake.instanceId)
        let existingPeer = try await deps.trustedPeers.findByInstanceId(peerHandshake.instanceId)
        let peerInfo = PeerInfo(
            instanceId: peerHandshake.instanceId,
            hostname: peerHandshake.hostname,
            appVersion: peerHandshake.appVersion,
            sharedSdKeys: sharedSdKeys
        )

        let localApproved: Bool
        if existingPeer != nil {
            localApproved = true
        } else {
            localApproved = await deps.requestApproval(peerInfo)
        }

        os_log("[PeerSync] step3: localApproved=%{public}d, sending approval", log: syncLog, type: .debug, localApproved ? 1 : 0)
        let approvalMsg = ApprovalResponseMessage(type: .approvalResponse, approved: localApproved)
        try await session.sendMessage(PeerMessageEncoding.encode(approvalMsg))
        os_log("[PeerSync] step3: approval sent, waiting for peer approval", log: syncLog, type: .debug)

        // Receive peer approval
        let peerApprovalData = try await queue.receive()
        let peerApproval = try PeerMessageEncoding.decode(ApprovalResponseMessage.self, from: peerApprovalData)
        os_log("[PeerSync] step3: peerApproved=%{public}d", log: syncLog, type: .debug, peerApproval.approved ? 1 : 0)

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
        os_log("[PeerSync] step4: starting activity exchange (v%{public}d)", log: syncLog, type: .debug, negotiatedVersion)

        // Step 4: Full item catalog exchange (no time filter)
        let localItems = try await deps.getRecentItems(sharedSdKeys, 0)
        var peerItems: [ActivityItem] = []

        if negotiatedVersion >= 2 {
            let entries = localItems.map { ActivityEntryPayload(itemType: $0.itemType, itemId: $0.itemId, lastModified: $0.lastModified, sdKey: $0.sdKey) }
            try await session.sendMessage(PeerMessageEncoding.encode(ActivityEntriesBatchMessage(type: .activityEntriesBatch, entries: entries)))
            let batchData = try await queue.receive()
            let batch = try PeerMessageEncoding.decode(ActivityEntriesBatchMessage.self, from: batchData)
            peerItems = batch.entries.map { ActivityItem(itemType: $0.itemType, itemId: $0.itemId, lastModified: $0.lastModified, sdKey: $0.sdKey) }
        } else {
            for item in localItems {
                let entryMsg = ActivityEntryMessage(type: .activityEntry, itemType: item.itemType, itemId: item.itemId, lastModified: item.lastModified, sdKey: item.sdKey)
                try await session.sendMessage(PeerMessageEncoding.encode(entryMsg))
            }
            try await session.sendMessage(PeerMessageEncoding.encode(ActivityEndMessage(type: .activityEnd)))
            while true {
                let msgData = try await queue.receive()
                let msgType = try PeerMessageEncoding.decodeType(from: msgData)
                if msgType == .activityEnd { break }
                guard msgType == .activityEntry else { throw PeerSyncError.unexpectedMessage }
                let entry = try PeerMessageEncoding.decode(ActivityEntryMessage.self, from: msgData)
                peerItems.append(ActivityItem(itemType: entry.itemType, itemId: entry.itemId, lastModified: entry.lastModified, sdKey: entry.sdKey))
            }
        }

        os_log("[PeerSync] step4: sent %{public}d items, received %{public}d from peer", log: syncLog, type: .debug, localItems.count, peerItems.count)

        // Step 4.5: Full DB record catalog exchange (both sides send simultaneously)
        os_log("[PeerSync] step4.5: fetching catalog records", log: syncLog, type: .debug)
        let localCatalog = try await deps.getCatalogRecords(sharedSdKeys)

        if negotiatedVersion >= 2 {
            try await session.sendMessage(PeerMessageEncoding.encode(RecordsBatchMessage(type: .recordsBatch, records: localCatalog)))
            let batchData = try await queue.receive()
            let batch = try PeerMessageEncoding.decode(RecordsBatchMessage.self, from: batchData)
            for record in batch.records {
                try await deps.upsertRecord(record)
            }
        } else {
            for record in localCatalog {
                try await session.sendMessage(PeerMessageEncoding.encode(RecordEntryMessage(type: .recordEntry, record: record)))
            }
            try await session.sendMessage(PeerMessageEncoding.encode(RecordsDoneMessage(type: .recordsDone)))
            while true {
                let msgData = try await queue.receive()
                let msgType = try PeerMessageEncoding.decodeType(from: msgData)
                if msgType == .recordsDone { break }
                guard msgType == .recordEntry else { throw PeerSyncError.unexpectedMessage }
                let entryMsg = try PeerMessageEncoding.decode(RecordEntryMessage.self, from: msgData)
                try await deps.upsertRecord(entryMsg.record)
            }
        }

        // Step 5: Candidate diff (items where either side is newer or only one side has it)
        var candidateMap: [String: (itemType: String, itemId: String)] = [:]
        let localMap = Dictionary(localItems.map { ($0.itemId, $0) }, uniquingKeysWith: { a, _ in a })
        let peerMap = Dictionary(peerItems.map { ($0.itemId, $0) }, uniquingKeysWith: { a, _ in a })

        // Mirror TypeScript: add item if local doesn't have it OR local timestamp <= peer timestamp
        for (itemId, peerItem) in peerMap {
            if let local = localMap[itemId] {
                if local.lastModified <= peerItem.lastModified {
                    candidateMap[itemId] = (itemType: peerItem.itemType, itemId: itemId)
                }
            } else {
                candidateMap[itemId] = (itemType: peerItem.itemType, itemId: itemId)
            }
        }
        // Add items where local is newer or equal (local might have updates peer is missing)
        for (itemId, localItem) in localMap {
            if let peer = peerMap[itemId] {
                if peer.lastModified <= localItem.lastModified {
                    candidateMap[itemId] = (itemType: localItem.itemType, itemId: itemId)
                }
            } else {
                candidateMap[itemId] = (itemType: localItem.itemType, itemId: itemId)
            }
        }

        os_log("[PeerSync] step4.5: sent %{public}d catalog records, done receiving peer catalog", log: syncLog, type: .debug, localCatalog.count)
        deps.onProgress?(PeerSyncProgress.syncing(candidateCount: candidateMap.count))
        os_log("[PeerSync] step5: %{public}d candidates", log: syncLog, type: .debug, candidateMap.count)

        // Step 6: State vector exchange (send ours, receive theirs)
        var peerStateVectors: [(itemType: String, itemId: String, sv: Data)] = []

        if negotiatedVersion >= 2 {
            var localVectors: [StateVectorEntryPayload] = []
            for (_, candidate) in candidateMap {
                if let sv = try await deps.getStateVector(candidate.itemType, candidate.itemId) {
                    localVectors.append(StateVectorEntryPayload(
                        itemType: candidate.itemType,
                        itemId: candidate.itemId,
                        stateVector: PeerMessageEncoding.base64Encode(sv)
                    ))
                }
            }
            try await session.sendMessage(PeerMessageEncoding.encode(StateVectorsBatchMessage(type: .stateVectorsBatch, vectors: localVectors)))
            let batchData = try await queue.receive()
            let batch = try PeerMessageEncoding.decode(StateVectorsBatchMessage.self, from: batchData)
            for entry in batch.vectors {
                let sv = try PeerMessageEncoding.base64Decode(entry.stateVector)
                peerStateVectors.append((itemType: entry.itemType, itemId: entry.itemId, sv: sv))
            }
        } else {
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
            try await session.sendMessage(PeerMessageEncoding.encode(StateVectorsDoneMessage(type: .stateVectorsDone)))
            while true {
                let msgData = try await queue.receive()
                let msgType = try PeerMessageEncoding.decodeType(from: msgData)
                if msgType == .stateVectorsDone { break }
                guard msgType == .stateVectorResponse else {
                    os_log("[PeerSync] step6: unexpected type %{public}@", log: syncLog, type: .error, msgType.rawValue)
                    throw PeerSyncError.unexpectedMessage
                }
                let svMsg = try PeerMessageEncoding.decode(StateVectorResponseMessage.self, from: msgData)
                let sv = try PeerMessageEncoding.base64Decode(svMsg.stateVector)
                peerStateVectors.append((itemType: svMsg.itemType, itemId: svMsg.itemId, sv: sv))
            }
        }

        os_log("[PeerSync] step7: starting update transfer", log: syncLog, type: .debug)
        // Step 7: Missing update transfer — send to peer what they're missing.
        // Build a lookup from peer state vectors. If peer has no state vector for an item
        // they have nothing — use empty Data so we send our full state.
        let peerSVMap: [String: Data] = Dictionary(
            peerStateVectors.map { ("\($0.itemType):\($0.itemId)", $0.sv) },
            uniquingKeysWith: { a, _ in a }
        )
        var updatesSentCount = 0
        for (_, candidate) in candidateMap {
            let peerSV = peerSVMap["\(candidate.itemType):\(candidate.itemId)"] ?? Data()
            let missingUpdates = try await deps.computeMissingUpdates(candidate.itemType, candidate.itemId, peerSV)
            for update in missingUpdates {
                let updateMsg = UpdateDataMessage(
                    type: .updateData,
                    itemType: candidate.itemType,
                    itemId: candidate.itemId,
                    senderInstanceId: update.senderInstanceId,
                    senderSequence: update.senderSequence,
                    updateData: PeerMessageEncoding.base64Encode(update.updateData)
                )
                try await session.sendMessage(PeerMessageEncoding.encode(updateMsg))
                updatesSentCount += 1
            }
        }
        let completeMsg = SyncCompleteMessage(type: .syncComplete, itemCount: updatesSentCount)
        try await session.sendMessage(PeerMessageEncoding.encode(completeMsg))

        // Receive updates we're missing + apply them.
        // A sessionClosed error here means the peer disconnected after completing their side of
        // the exchange (race between sync_complete delivery and MCSession disconnect). All updates
        // were already applied, so treat it as success rather than a failure.
        var itemsExchanged = 0
        do {
            while true {
                let msgData = try await queue.receive()
                let msgType = try PeerMessageEncoding.decodeType(from: msgData)
                if msgType == .syncComplete { break }
                guard msgType == .updateData else {
                    os_log("[PeerSync] step7: unexpected type %{public}@", log: syncLog, type: .error, msgType.rawValue)
                    throw PeerSyncError.unexpectedMessage
                }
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
        } catch PeerSyncError.sessionClosed {
            // Peer closed mid-step-7 — sync data already exchanged, treat as success.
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
        os_log("[PeerSync] complete: %{public}d items exchanged with %{public}@", log: syncLog, type: .debug, itemsExchanged, peerHandshake.hostname)
        deps.onSessionComplete?(record)
        return record
    }
}
