export type PeerSyncItemType = 'note' | 'task' | 'folder' | 'project';

export interface PeerSyncSession {
  sendMessage(data: Uint8Array): Promise<void>;
  onMessage(handler: (data: Uint8Array) => void): void;
  onClose(handler: () => void): void;
  close(): void;
}

// ---- Protocol message types ----

export interface HandshakeMessage {
  type: 'handshake';
  instanceId: string;
  hostname: string;
  sdKeys: string[];
  appVersion: string;
  protocolVersion?: number; // absent ⇒ 1
}

export interface ApprovalResponseMessage {
  type: 'approval_response';
  approved: boolean;
}

export interface ActivityEntryMessage {
  type: 'activity_entry';
  itemType: PeerSyncItemType;
  itemId: string;
  lastModified: number;
  sdKey: string;
}

export interface ActivityEndMessage {
  type: 'activity_end';
}

export interface ActivityEntriesBatchMessage {
  type: 'activity_entries_batch';
  entries: ActivityItem[];
}

export interface StateVectorResponseMessage {
  type: 'state_vector_response';
  itemType: PeerSyncItemType;
  itemId: string;
  stateVector: string; // base64-encoded Uint8Array
}

export interface StateVectorsDoneMessage {
  type: 'state_vectors_done';
}

export interface StateVectorEntry {
  itemType: PeerSyncItemType;
  itemId: string;
  stateVector: string; // base64
}

export interface StateVectorsBatchMessage {
  type: 'state_vectors_batch';
  vectors: StateVectorEntry[];
}

export interface UpdateDataMessage {
  type: 'update_data';
  itemType: PeerSyncItemType;
  itemId: string;
  senderInstanceId: string;
  senderSequence: number;
  updateData: string; // base64-encoded Uint8Array
}

export interface SyncCompleteMessage {
  type: 'sync_complete';
  itemCount: number;
}

// ---- Catalog record types (step 4.5: DB record exchange) ----

export interface CatalogProjectState {
  id: string;
  name: string;
  color: string;
  isTerminal: boolean;
  sortOrder: number;
}

export interface CatalogProjectType {
  id: string;
  name: string;
  icon: string | null;
  sortOrder: number;
}

export type CatalogRecord =
  | {
      itemType: 'note';
      id: string;
      sdKey: string;
      title: string;
      folderId: string | null;
      created: number;
      modified: number;
      deleted: boolean;
      pinned: boolean;
      contentPreview: string | null;
      contentText: string | null;
      listPosition: string | null;
      folderListPosition: string | null;
      headingsJson: string | null;
    }
  | {
      itemType: 'task';
      id: string; // = notes.id = tasks.note_id
      sdKey: string;
      title: string;
      folderId: string | null;
      created: number;
      modified: number;
      deleted: boolean;
      pinned: boolean;
      contentPreview: string | null;
      contentText: string | null;
      listPosition: string | null;
      folderListPosition: string | null;
      headingsJson: string | null;
      projectId: string;
      stateId: string;
      priority: number;
      typeId: string | null;
      typeIdsJson: string | null;
      parentTaskId: string | null;
      position: string | null;
      taskListPosition: string | null;
      taskFolderListPosition: string | null;
      assigneeId: string | null;
      taskCreated: number;
      taskModified: number;
    }
  | {
      itemType: 'project';
      id: string;
      sdKey: string;
      name: string;
      slugPrefix: string;
      description: string | null;
      defaultFolderId: string | null;
      deleted: boolean;
      purged: boolean;
      created: number;
      modified: number;
      sortOrder: number;
      states: CatalogProjectState[];
      types: CatalogProjectType[];
    }
  | {
      itemType: 'folder';
      id: string;
      sdKey: string;
      name: string;
      parentId: string | null;
      order: number;
      deleted: boolean;
    };

export interface RecordEntryMessage {
  type: 'record_entry';
  record: CatalogRecord;
}

export interface RecordsDoneMessage {
  type: 'records_done';
}

export interface RecordsBatchMessage {
  type: 'records_batch';
  records: CatalogRecord[];
}

export interface UpdateDataEntry {
  itemType: PeerSyncItemType;
  itemId: string;
  senderInstanceId: string;
  senderSequence: number;
  updateData: string; // base64
}

export interface UpdateDataBatchMessage {
  type: 'update_data_batch';
  updates: UpdateDataEntry[];
}

export type PeerMessage =
  | HandshakeMessage
  | ApprovalResponseMessage
  | ActivityEntryMessage
  | ActivityEndMessage
  | ActivityEntriesBatchMessage
  | StateVectorResponseMessage
  | StateVectorsDoneMessage
  | StateVectorsBatchMessage
  | UpdateDataMessage
  | UpdateDataBatchMessage
  | SyncCompleteMessage
  | RecordEntryMessage
  | RecordsDoneMessage
  | RecordsBatchMessage;

// ---- Discovery types ----

export interface DiscoveredPeer {
  id: string;
  displayName: string;
}

export type PeerSyncProgress =
  | { type: 'handshaking' }
  | { type: 'exchangingLogs' }
  | { type: 'syncing'; candidateCount: number; current: number }
  | { type: 'computing'; current: number; total: number };

// ---- Supporting types ----

export interface ActivityItem {
  itemType: PeerSyncItemType;
  itemId: string;
  lastModified: number;
  sdKey: string;
}

export interface PeerInfo {
  instanceId: string;
  hostname: string;
  sharedSdKeys: string[];
  appVersion: string;
}

export interface MissingUpdate {
  senderInstanceId: string;
  senderSequence: number;
  updateData: Uint8Array;
}

export interface ReceivedUpdate {
  itemType: PeerSyncItemType;
  itemId: string;
  senderInstanceId: string;
  senderSequence: number;
  updateData: Uint8Array;
}

export interface SyncSessionRecord {
  timestamp: number;
  peerInstanceId: string;
  peerHostname: string;
  itemsExchanged: number;
  errors: string[];
}

export interface TrustedPeer {
  instanceId: string;
  deviceName: string;
  sharedSdKeys: string[];
  approvedAt: number;
}

// ---- Dependency port interfaces ----

export interface TrustedPeersPort {
  findByInstanceId(instanceId: string): Promise<TrustedPeer | null>;
  add(peer: TrustedPeer): Promise<void>;
}

export interface PeerPendingUpdatesPort {
  insert(update: ReceivedUpdate): Promise<void>;
}

export interface PeerSyncDependencies {
  instanceId: string;
  hostname: string;
  appVersion: string;
  localSdKeys: string[];
  trustedPeers: TrustedPeersPort;
  peerPendingUpdates: PeerPendingUpdatesPort;
  getRecentItems(sdKeys: string[], sinceMs: number): Promise<ActivityItem[]>;
  getStateVector(itemType: PeerSyncItemType, itemId: string): Promise<Uint8Array | null>;
  computeMissingUpdates(
    itemType: PeerSyncItemType,
    itemId: string,
    remoteStateVector: Uint8Array
  ): Promise<MissingUpdate[]>;
  applyUpdate(update: ReceivedUpdate): Promise<void>;
  getCatalogRecords(sdKeys: string[]): Promise<CatalogRecord[]>;
  upsertRecord(record: CatalogRecord): Promise<void>;
  requestApproval(peer: PeerInfo): Promise<boolean>;
  onProgress?: (progress: PeerSyncProgress) => void;
  onSessionComplete?: (session: SyncSessionRecord) => void;
}

export const ACTIVITY_LOOKBACK_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
