import Foundation

// MARK: - MPCSyncStorage

/// Abstracts all storage I/O for MPCSyncEngine unit-testability.
@MainActor
protocol MPCSyncStorage: AnyObject {
    /// ActivityWatermarks describing MY current log position to send to peer.
    var myActivityWatermarks: [ActivityWatermark] { get }

    /// Items in MY polling group (I know they exist but crdtlog not yet downloaded).
    var pollingGroupItems: [ItemRef] { get }

    /// Given peer's reported watermarks (their current log positions),
    /// return items I should request state vectors for.
    func candidateItems(forPeerWatermarks peerWatermarks: [ActivityWatermark]) -> [ItemRef]

    /// Get CRDT diff bytes for an item given a remote state vector.
    /// Pass Data() as remoteStateVector to request the full state.
    /// Returns nil if data is unavailable for this item.
    func encodeDiff(for item: ItemRef, remoteStateVector: Data) -> Data?

    /// Apply an MPC-received update in memory. Must NOT write to the SD.
    func applyMPCUpdate(_ data: Data, for item: ItemRef)

    /// All deletion entries this device has recorded, to share with peer.
    var allDeletions: [MPCDeletionEntry] { get }

    /// Apply deletion entries received from peer.
    func applyDeletions(_ entries: [MPCDeletionEntry])
}
