export type PeerSyncItemType = 'note' | 'task' | 'folder' | 'project';

export interface PeerSyncSession {
  sendMessage(data: Uint8Array): Promise<void>;
  onMessage(handler: (data: Uint8Array) => void): void;
  close(): void;
}

// ---- Protocol message types ----

export interface HandshakeMessage {
  type: 'handshake';
  instanceId: string;
  hostname: string;
  sdKeys: string[];
  appVersion: string;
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

export interface StateVectorResponseMessage {
  type: 'state_vector_response';
  itemType: PeerSyncItemType;
  itemId: string;
  stateVector: string; // base64-encoded Uint8Array
}

export interface StateVectorsDoneMessage {
  type: 'state_vectors_done';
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

export type PeerMessage =
  | HandshakeMessage
  | ApprovalResponseMessage
  | ActivityEntryMessage
  | ActivityEndMessage
  | StateVectorResponseMessage
  | StateVectorsDoneMessage
  | UpdateDataMessage
  | SyncCompleteMessage;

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
  requestApproval(peer: PeerInfo): Promise<boolean>;
  onSessionComplete?: (session: SyncSessionRecord) => void;
}

export const ACTIVITY_LOOKBACK_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
