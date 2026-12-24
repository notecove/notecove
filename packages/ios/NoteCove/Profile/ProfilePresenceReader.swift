import Foundation

/// Profile presence data structure (matches shared schema)
struct ProfilePresence: Codable {
    let profileId: String
    let instanceId: String
    let profileName: String?
    let user: String?
    let username: String?
    let hostname: String?
    let platform: String?
    let appVersion: String?
    let lastUpdated: Int?
}

/// Reads profile presence files from storage directories and caches them in the database
@MainActor
class ProfilePresenceReader {
    private let databaseManager: DatabaseManager

    init(databaseManager: DatabaseManager = .shared) {
        self.databaseManager = databaseManager
    }

    /// Read a single presence file and cache it in the database
    /// Falls back to cached value if file is missing or corrupt
    ///
    /// - Parameters:
    ///   - sdPath: Path to the storage directory
    ///   - sdId: ID of the storage directory
    ///   - profileId: ID of the profile to read
    /// - Returns: The cached presence data, or nil if not found and not cached
    func readAndCachePresence(sdPath: URL, sdId: String, profileId: String) throws -> CachedProfilePresence? {
        let presenceFilePath = sdPath
            .appendingPathComponent("profiles")
            .appendingPathComponent("\(profileId).json")

        do {
            // Try to read the presence file
            let data = try SDFileGateway.shared.readFile(presenceFilePath)
            let presence = try JSONDecoder().decode(ProfilePresence.self, from: data)

            // Normalize UUIDs to compact format (remove hyphens)
            let normalizedProfileId = normalizeUuid(presence.profileId)
            let normalizedInstanceId = normalizeUuid(presence.instanceId)

            // Create cached presence entry
            let cachedPresence = CachedProfilePresence(
                profileId: normalizedProfileId,
                instanceId: normalizedInstanceId,
                sdId: sdId,
                profileName: presence.profileName,
                user: presence.user,
                username: presence.username,
                hostname: presence.hostname,
                platform: presence.platform,
                appVersion: presence.appVersion,
                lastUpdated: presence.lastUpdated.map { Date(timeIntervalSince1970: TimeInterval($0) / 1000) },
                cachedAt: Date()
            )

            // Cache in database
            try databaseManager.upsertProfilePresence(cachedPresence)
            print("[ProfilePresenceReader] Cached presence for profile \(normalizedProfileId)")
            return cachedPresence
        } catch {
            // File is missing, corrupt, or unreadable - fall back to cache
            print("[ProfilePresenceReader] Could not read presence file for \(profileId), using cache: \(error)")
            return try databaseManager.getProfilePresence(profileId: profileId, sdId: sdId)
        }
    }

    /// Read all presence files from an SD's profiles directory
    /// Skips corrupt files but uses cached values for them if available
    ///
    /// - Parameters:
    ///   - sdPath: Path to the storage directory
    ///   - sdId: ID of the storage directory
    ///   - ownProfileId: Optional own profile ID to skip (don't cache own presence)
    /// - Returns: Array of presence data (from files or cache)
    func readAllPresenceFiles(sdPath: URL, sdId: String, ownProfileId: String? = nil) throws -> [CachedProfilePresence] {
        let profilesDir = sdPath.appendingPathComponent("profiles")

        // Check if profiles directory exists
        guard FileManager.default.fileExists(atPath: profilesDir.path) else {
            print("[ProfilePresenceReader] Profiles directory does not exist: \(profilesDir.path)")
            return []
        }

        do {
            // List all .json files in the profiles directory
            let entries = try FileManager.default.contentsOfDirectory(atPath: profilesDir.path)
            let jsonFiles = entries.filter { $0.hasSuffix(".json") }

            print("[ProfilePresenceReader] Found \(jsonFiles.count) profile files in \(sdId)")

            // Read each presence file
            var results: [CachedProfilePresence] = []
            for filename in jsonFiles {
                let profileId = filename.replacingOccurrences(of: ".json", with: "")

                // Skip own profile
                if let ownProfileId = ownProfileId, normalizeUuid(profileId) == normalizeUuid(ownProfileId) {
                    print("[ProfilePresenceReader] Skipping own profile: \(profileId)")
                    continue
                }

                if let presence = try readAndCachePresence(sdPath: sdPath, sdId: sdId, profileId: profileId) {
                    results.append(presence)
                }
            }

            print("[ProfilePresenceReader] Successfully read \(results.count) profile presences")
            return results
        } catch {
            print("[ProfilePresenceReader] Error reading profiles directory: \(error)")
            // Fall back to cached presences for this SD
            return try databaseManager.getProfilePresencesBySd(sdId: sdId)
        }
    }

    /// Normalize UUID to compact format (remove hyphens)
    private func normalizeUuid(_ uuid: String) -> String {
        uuid.replacingOccurrences(of: "-", with: "").lowercased()
    }
}
