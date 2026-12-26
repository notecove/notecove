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
    /// Insert a received peer update into peer_pending_updates.
    nonisolated func insertPeerPendingUpdate(record: PeerPendingUpdateRecord) throws {
        try poolForCRUD.write { db in
            try record.insert(db)
        }
    }

    /// Delete peer_pending_updates rows whose sender_sequence is <= the given threshold.
    /// Called after iCloud delivers a .crdtlog file — rows covered by the new vector clock
    /// are redundant and can be removed.
    nonisolated func deletePeerPendingUpdates(
        itemId: String,
        itemType: String,
        senderInstanceId: String,
        senderSequence: Int64
    ) throws {
        try poolForCRUD.write { db in
            try db.execute(
                sql: """
                    DELETE FROM peer_pending_updates
                    WHERE item_id = ? AND item_type = ? AND sender_instance_id = ? AND sender_sequence <= ?
                """,
                arguments: [itemId, itemType, senderInstanceId, senderSequence]
            )
        }
    }

    /// Delete ALL peer_pending_updates rows for an item.
    /// Called by applyAllPeerPendingUpdates after a successful disk-path merge: the on-disk
    /// CRDT state is now authoritative, so all pending rows are redundant.
    nonisolated func deleteAllPeerPendingUpdates(itemId: String, itemType: String) throws {
        try poolForCRUD.write { db in
            try db.execute(
                sql: "DELETE FROM peer_pending_updates WHERE item_id = ? AND item_type = ?",
                arguments: [itemId, itemType]
            )
        }
    }

    /// Return all distinct (itemId, itemType, senderInstanceId) groups in peer_pending_updates.
    /// Used by the startup sweep to enumerate items with pending rows without loading full update data.
    nonisolated func getAllPeerPendingGroups() throws -> [PeerPendingGroup] {
        try poolForCRUD.read { db in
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

    /// Fetch all pending updates for an item, ordered by sender_sequence ASC.
    /// Used by the post-nearby-sync sweep to apply CRDT deltas before iCloud delivers canonical files.
    nonisolated func fetchPendingUpdates(itemId: String, itemType: String) throws -> [PeerPendingUpdateRecord] {
        try poolForCRUD.read { db in
            try PeerPendingUpdateRecord.fetchAll(
                db,
                sql: """
                    SELECT * FROM peer_pending_updates
                    WHERE item_id = ? AND item_type = ?
                    ORDER BY sender_sequence ASC
                """,
                arguments: [itemId, itemType]
            )
        }
    }
}
