export interface MPCCallbacks {
  onPeerFound?: (peerId: string) => void;
  onPeerLost?: (peerId: string) => void;
  onConnected?: (peerId: string) => void;
  onDisconnected?: (peerId: string) => void;
  onDataReceived?: (peerId: string, data: Buffer) => void;
}

export interface MPCNativeAddon {
  create(displayName: string): number;
  startAdvertising(sessionId: number): void;
  startBrowsing(sessionId: number): void;
  stopAll(sessionId: number): void;
  sendData(sessionId: number, peerId: string, data: Buffer): void;
  invitePeer(sessionId: number, peerId: string): void;
  setCallbacks(sessionId: number, callbacks: MPCCallbacks): void;
  destroy(sessionId: number): void;
}
