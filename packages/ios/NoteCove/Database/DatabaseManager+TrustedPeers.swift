import Foundation
import GRDB

// MARK: - Trusted Peers Operations

extension DatabaseManager {
    /// Upsert a trusted peer (insert or replace by instanceId).
    nonisolated func upsertTrustedPeer(instanceId: String, deviceName: String, sharedSdKeys: [String], approvedAt: Int64) throws {
        let keysJson = try String(data: JSONEncoder().encode(sharedSdKeys), encoding: .utf8) ?? "[]"
        try poolForCRUD.write { db in
            try db.execute(sql: """
                INSERT INTO trusted_peers (instance_id, device_name, shared_sd_keys, approved_at)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(instance_id) DO UPDATE SET
                    device_name = excluded.device_name,
                    shared_sd_keys = excluded.shared_sd_keys,
                    approved_at = excluded.approved_at
            """, arguments: [instanceId, deviceName, keysJson, approvedAt])
        }
    }

    /// Fetch a trusted peer by instanceId. Returns nil if not found.
    nonisolated func fetchTrustedPeer(instanceId: String) throws -> TrustedPeerRecord? {
        try poolForCRUD.read { db in
            try TrustedPeerRecord
                .filter(TrustedPeerRecord.Columns.instanceId == instanceId)
                .fetchOne(db)
        }
    }

    /// Fetch all trusted peers.
    nonisolated func fetchAllTrustedPeers() throws -> [TrustedPeerRecord] {
        try poolForCRUD.read { db in
            try TrustedPeerRecord.fetchAll(db)
        }
    }

    /// Delete a trusted peer by instanceId.
    nonisolated func deleteTrustedPeer(instanceId: String) throws {
        try poolForCRUD.write { db in
            try db.execute(sql: "DELETE FROM trusted_peers WHERE instance_id = ?", arguments: [instanceId])
        }
    }
}
