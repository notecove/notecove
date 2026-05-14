import Foundation

// MARK: - Session Protocol

protocol PeerSyncSession: AnyObject, Sendable {
    func sendMessage(_ data: Data) async throws
    func onMessage(_ handler: @escaping @Sendable (Data) -> Void)
    func onClose(_ handler: @escaping @Sendable () -> Void)
    func close()
    var closed: Bool { get }
}

// MARK: - Discovered Peer

struct DiscoveredPeer: Identifiable, Sendable, Equatable {
    let id: String          // MCPeerID.displayName (Phase 1; not guaranteed unique across same-named devices)
    let displayName: String
}

// MARK: - Peer Discovery Session

/// Extends PeerSyncSession so the same MCPeerSyncSession object handles both discovery and data exchange.
protocol PeerDiscoverySession: PeerSyncSession {
    func startBrowsing(
        onPeerFound: @escaping @Sendable (DiscoveredPeer) -> Void,
        onPeerLost: @escaping @Sendable (String) -> Void,
        onConnected: @escaping @Sendable (String) -> Void
    )
    func invitePeer(id: String)
    func stopBrowsing()
}

// MARK: - Peer Sync Progress (coordinator → manager callbacks)

enum PeerSyncProgress: Sendable {
    case handshaking
    case exchangingLogs
    case syncing(candidateCount: Int, current: Int)
    case computing(current: Int, total: Int)
}

// MARK: - Sync Error

enum SyncError: Equatable, Sendable {
    case noPeersFound
    case declined
    case interrupted
    case noSharedStorages
    case unknown
}

// MARK: - Nearby Sync State

enum NearbySyncState: Equatable, Sendable {
    case idle
    case discovering
    case connecting(peerName: String)
    case handshaking(peerName: String)
    case awaitingApproval(peerName: String)
    case exchangingLogs(peerName: String)
    case syncing(peerName: String, candidateCount: Int, current: Int)
    case computing(peerName: String, current: Int, total: Int)
    case done(peerName: String, itemsExchanged: Int)
    case failed(SyncError)
}

// MARK: - Domain Types

struct ActivityItem: Codable, Sendable {
    let itemType: String
    let itemId: String
    let lastModified: Int64
    let sdKey: String
}

struct TrustedPeer: Sendable {
    let instanceId: String
    let deviceName: String
    let sharedSdKeys: [String]
    let approvedAt: Int64
}

struct PeerInfo: Sendable {
    let instanceId: String
    let hostname: String
    let appVersion: String
    let sharedSdKeys: [String]
}

struct MissingUpdate: Sendable {
    let senderInstanceId: String
    let senderSequence: Int64
    let updateData: Data
}

struct ReceivedUpdate: Sendable {
    let itemType: String
    let itemId: String
    let senderInstanceId: String
    let senderSequence: Int64
    let updateData: Data
}

struct SyncSessionRecord: Sendable {
    let peerInstanceId: String
    let peerHostname: String
    let startedAt: Date
    let completedAt: Date
    let itemsExchanged: Int
}

// MARK: - Dependency Ports

protocol TrustedPeersPort: Sendable {
    func findByInstanceId(_ instanceId: String) async throws -> TrustedPeer?
    func add(_ peer: TrustedPeer) async throws
}

protocol PeerPendingUpdatesPort: Sendable {
    func insert(_ update: ReceivedUpdate) async throws
}

// MARK: - Dependencies

struct PeerSyncDependencies: Sendable {
    let instanceId: String
    let hostname: String
    let appVersion: String
    let localSdKeys: [String]
    let trustedPeers: any TrustedPeersPort
    let peerPendingUpdates: any PeerPendingUpdatesPort
    let getRecentItems: @Sendable ([String], Int64) async throws -> [ActivityItem]
    let getStateVector: @Sendable (String, String) async throws -> Data?
    let computeMissingUpdates: @Sendable (String, String, Data) async throws -> [MissingUpdate]
    let applyUpdate: @Sendable (ReceivedUpdate) async throws -> Void
    let getCatalogRecords: @Sendable ([String]) async throws -> [CatalogRecord]
    let upsertRecord: @Sendable (CatalogRecord) async throws -> Void
    let requestApproval: @Sendable (PeerInfo) async -> Bool
    let onSessionComplete: (@Sendable (SyncSessionRecord) -> Void)?
    let onProgress: (@Sendable (PeerSyncProgress) -> Void)?

    init(
        instanceId: String,
        hostname: String,
        appVersion: String,
        localSdKeys: [String],
        trustedPeers: any TrustedPeersPort,
        peerPendingUpdates: any PeerPendingUpdatesPort,
        getRecentItems: @escaping @Sendable ([String], Int64) async throws -> [ActivityItem],
        getStateVector: @escaping @Sendable (String, String) async throws -> Data?,
        computeMissingUpdates: @escaping @Sendable (String, String, Data) async throws -> [MissingUpdate],
        applyUpdate: @escaping @Sendable (ReceivedUpdate) async throws -> Void,
        getCatalogRecords: @escaping @Sendable ([String]) async throws -> [CatalogRecord],
        upsertRecord: @escaping @Sendable (CatalogRecord) async throws -> Void,
        requestApproval: @escaping @Sendable (PeerInfo) async -> Bool,
        onSessionComplete: (@Sendable (SyncSessionRecord) -> Void)? = nil,
        onProgress: (@Sendable (PeerSyncProgress) -> Void)? = nil
    ) {
        self.instanceId = instanceId
        self.hostname = hostname
        self.appVersion = appVersion
        self.localSdKeys = localSdKeys
        self.trustedPeers = trustedPeers
        self.peerPendingUpdates = peerPendingUpdates
        self.getRecentItems = getRecentItems
        self.getStateVector = getStateVector
        self.computeMissingUpdates = computeMissingUpdates
        self.applyUpdate = applyUpdate
        self.getCatalogRecords = getCatalogRecords
        self.upsertRecord = upsertRecord
        self.requestApproval = requestApproval
        self.onSessionComplete = onSessionComplete
        self.onProgress = onProgress
    }
}

// MARK: - Wire Message Types

enum PeerMessageType: String, Codable {
    case handshake
    case approvalResponse = "approval_response"
    case activityEntry = "activity_entry"
    case activityEnd = "activity_end"
    case activityEntriesBatch = "activity_entries_batch"
    case recordEntry = "record_entry"
    case recordsDone = "records_done"
    case recordsBatch = "records_batch"
    case stateVectorResponse = "state_vector_response"
    case stateVectorsDone = "state_vectors_done"
    case stateVectorsBatch = "state_vectors_batch"
    case updateData = "update_data"
    case updateDataBatch = "update_data_batch"
    case syncComplete = "sync_complete"
}

// MARK: - Catalog Record Types (Step 4.5)

struct CatalogProjectState: Codable, Sendable {
    let id: String
    let name: String
    let color: String
    let isTerminal: Bool
    let sortOrder: Int
}

struct CatalogProjectType: Codable, Sendable {
    let id: String
    let name: String
    let icon: String?
    let sortOrder: Int
}

enum CatalogRecord: Sendable {
    struct NotePayload: Codable, Sendable {
        let id: String; let sdKey: String; let title: String
        let folderId: String?; let created: Int64; let modified: Int64
        let deleted: Bool; let pinned: Bool
        let contentPreview: String?; let contentText: String?
        let listPosition: String?; let folderListPosition: String?; let headingsJson: String?
    }
    struct TaskPayload: Codable, Sendable {
        let id: String; let sdKey: String; let title: String
        let folderId: String?; let created: Int64; let modified: Int64
        let deleted: Bool; let pinned: Bool
        let contentPreview: String?; let contentText: String?
        let listPosition: String?; let folderListPosition: String?; let headingsJson: String?
        let projectId: String; let stateId: String; let priority: Int
        let typeId: String?; let typeIdsJson: String?
        let parentTaskId: String?; let position: String?
        let taskListPosition: String?; let taskFolderListPosition: String?
        let assigneeId: String?; let taskCreated: Int64; let taskModified: Int64
    }
    struct FolderPayload: Codable, Sendable {
        let id: String; let sdKey: String; let name: String
        let parentId: String?; let order: Int; let deleted: Bool
    }
    struct ProjectPayload: Codable, Sendable {
        let id: String; let sdKey: String; let name: String
        let slugPrefix: String; let description: String?; let defaultFolderId: String?
        let deleted: Bool; let purged: Bool
        let created: Int64; let modified: Int64; let sortOrder: Int
        let states: [CatalogProjectState]; let types: [CatalogProjectType]
    }

    case note(NotePayload)
    case task(TaskPayload)
    case folder(FolderPayload)
    case project(ProjectPayload)
}

extension CatalogRecord: Codable {
    private enum TypeKey: String, CodingKey { case itemType }

    init(from decoder: Decoder) throws {
        let typeContainer = try decoder.container(keyedBy: TypeKey.self)
        let itemType = try typeContainer.decode(String.self, forKey: .itemType)
        switch itemType {
        case "note":    self = .note(try NotePayload(from: decoder))
        case "task":    self = .task(try TaskPayload(from: decoder))
        case "folder":  self = .folder(try FolderPayload(from: decoder))
        case "project": self = .project(try ProjectPayload(from: decoder))
        default: throw DecodingError.dataCorruptedError(
            forKey: .itemType, in: typeContainer,
            debugDescription: "Unknown itemType: \(itemType)"
        )
        }
    }

    func encode(to encoder: Encoder) throws {
        var typeContainer = encoder.container(keyedBy: TypeKey.self)
        switch self {
        case .note(let p):
            try typeContainer.encode("note", forKey: .itemType)
            try p.encode(to: encoder)
        case .task(let p):
            try typeContainer.encode("task", forKey: .itemType)
            try p.encode(to: encoder)
        case .folder(let p):
            try typeContainer.encode("folder", forKey: .itemType)
            try p.encode(to: encoder)
        case .project(let p):
            try typeContainer.encode("project", forKey: .itemType)
            try p.encode(to: encoder)
        }
    }
}

struct HandshakeMessage: Codable {
    let type: PeerMessageType
    let instanceId: String
    let hostname: String
    let appVersion: String
    let sdKeys: [String]
    let protocolVersion: Int? // nil ⇒ v1
}

struct ApprovalResponseMessage: Codable {
    let type: PeerMessageType
    let approved: Bool
}

struct ActivityEntryMessage: Codable {
    let type: PeerMessageType
    let itemType: String
    let itemId: String
    let lastModified: Int64
    let sdKey: String
}

struct ActivityEndMessage: Codable {
    let type: PeerMessageType
}

struct ActivityEntryPayload: Codable, Sendable {
    let itemType: String
    let itemId: String
    let lastModified: Int64
    let sdKey: String
}

struct ActivityEntriesBatchMessage: Codable {
    let type: PeerMessageType
    let entries: [ActivityEntryPayload]
}

struct StateVectorResponseMessage: Codable {
    let type: PeerMessageType
    let itemType: String
    let itemId: String
    let stateVector: String  // base64
}

struct StateVectorsDoneMessage: Codable {
    let type: PeerMessageType
}

struct StateVectorEntryPayload: Codable, Sendable {
    let itemType: String
    let itemId: String
    let stateVector: String // base64
}

struct StateVectorsBatchMessage: Codable {
    let type: PeerMessageType
    let vectors: [StateVectorEntryPayload]
}

struct UpdateDataMessage: Codable {
    let type: PeerMessageType
    let itemType: String
    let itemId: String
    let senderInstanceId: String
    let senderSequence: Int64
    let updateData: String  // base64
}

struct RecordEntryMessage: Codable {
    let type: PeerMessageType
    let record: CatalogRecord
}

struct RecordsDoneMessage: Codable {
    let type: PeerMessageType
}

struct RecordsBatchMessage: Codable {
    let type: PeerMessageType
    let records: [CatalogRecord]
}

struct UpdateDataEntry: Codable, Sendable {
    let itemType: String
    let itemId: String
    let senderInstanceId: String
    let senderSequence: Int64
    let updateData: String // base64
}

struct UpdateDataBatchMessage: Codable {
    let type: PeerMessageType
    let updates: [UpdateDataEntry]
}

struct SyncCompleteMessage: Codable {
    let type: PeerMessageType
    let itemCount: Int
}

// MARK: - Encoding Helpers

enum PeerMessageEncoding {
    static func encode<T: Encodable>(_ msg: T) throws -> Data {
        try JSONEncoder().encode(msg)
    }

    static func decodeType(from data: Data) throws -> PeerMessageType {
        let partial = try JSONDecoder().decode(TypeWrapper.self, from: data)
        return partial.type
    }

    static func decode<T: Decodable>(_ type: T.Type, from data: Data) throws -> T {
        try JSONDecoder().decode(type, from: data)
    }

    static func base64Encode(_ data: Data) -> String {
        data.base64EncodedString()
    }

    static func base64Decode(_ str: String) throws -> Data {
        guard let data = Data(base64Encoded: str) else {
            throw PeerSyncError.invalidEncoding
        }
        return data
    }

    private struct TypeWrapper: Decodable {
        let type: PeerMessageType
    }
}

enum PeerSyncError: Error {
    case invalidEncoding
    case unexpectedMessage
    case sessionClosed
    case timeout
    case noSharedSDs
    case declined
}
