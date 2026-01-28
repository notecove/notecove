import Foundation

/// Cached profile presence from another user's profile file
/// Matches CachedProfilePresence from shared schema
struct CachedProfilePresence: Identifiable {
    let profileId: String
    let instanceId: String?
    let sdId: String
    let profileName: String?
    let user: String?
    let username: String?
    let hostname: String?
    let platform: String?
    let appVersion: String?
    let lastUpdated: Date?
    let cachedAt: Date

    var id: String {
        "\(profileId)_\(sdId)"
    }
}

// MARK: - Database Row Conversion

extension CachedProfilePresence {
    /// Initialize from database row (GRDB)
    init(row: [String: Any]) {
        self.profileId = row["profile_id"] as? String ?? ""
        self.instanceId = row["instance_id"] as? String
        self.sdId = row["sd_id"] as? String ?? ""
        self.profileName = row["profile_name"] as? String
        self.user = row["user"] as? String
        self.username = row["username"] as? String
        self.hostname = row["hostname"] as? String
        self.platform = row["platform"] as? String
        self.appVersion = row["app_version"] as? String

        if let lastUpdatedMs = row["last_updated"] as? Int {
            self.lastUpdated = Date(timeIntervalSince1970: TimeInterval(lastUpdatedMs) / 1000)
        } else {
            self.lastUpdated = nil
        }

        let cachedAtMs = row["cached_at"] as? Int ?? 0
        self.cachedAt = Date(timeIntervalSince1970: TimeInterval(cachedAtMs) / 1000)
    }
}
