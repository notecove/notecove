import Foundation
import GRDB

/// Represents a distinct (itemId, itemType, senderInstanceId) group in peer_pending_updates.
/// Used by the startup sweep to find items that need cleanup after iCloud delivery.
struct PeerPendingGroup {
    let itemId: String
    let itemType: String
    let senderInstanceId: String
}

// MARK: - peer_pending_updates Operations

extension DatabaseManager {
    /// Delete peer_pending_updates rows whose sender_sequence is <= the given threshold.
    /// Called after iCloud delivers a .crdtlog file — rows covered by the new vector clock
    /// are redundant and can be removed.
    func deletePeerPendingUpdates(
        itemId: String,
        itemType: String,
        senderInstanceId: String,
        senderSequence: Int64
    ) throws {
        try pool.write { db in
            try db.execute(
                sql: """
                    DELETE FROM peer_pending_updates
                    WHERE item_id = ? AND item_type = ? AND sender_instance_id = ? AND sender_sequence <= ?
                """,
                arguments: [itemId, itemType, senderInstanceId, senderSequence]
            )
        }
    }

    /// Return all distinct (itemId, itemType, senderInstanceId) groups in peer_pending_updates.
    /// Used by the startup sweep to enumerate items with pending rows without loading full update data.
    func getAllPeerPendingGroups() throws -> [PeerPendingGroup] {
        try pool.read { db in
            let rows = try Row.fetchAll(
                db,
                sql: "SELECT DISTINCT item_id, item_type, sender_instance_id FROM peer_pending_updates"
            )
            return rows.map {
                PeerPendingGroup(
                    itemId: $0["item_id"],
                    itemType: $0["item_type"],
                    senderInstanceId: $0["sender_instance_id"]
                )
            }
        }
    }
}
