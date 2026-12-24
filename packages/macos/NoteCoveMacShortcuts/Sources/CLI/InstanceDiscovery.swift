import Foundation

/// A running Notecove Desktop instance from the registry.
public struct InstanceInfo: Decodable, Sendable {
    public let instanceId: String
    public let profileId: String
    public let profileName: String
    public let pid: Int
    public let socketPath: String
    public let startedAt: Int64
    public let version: String
}

/// Reads the Notecove instance registry to locate running Desktop instances.
public struct InstanceDiscovery: Sendable {
    public let registryDirectory: URL

    public init(registryDirectory: URL) {
        self.registryDirectory = registryDirectory
    }

    /// Default registry directory on macOS.
    public static var defaultRegistryDirectory: URL {
        let support = FileManager.default.urls(for: .applicationSupportDirectory,
                                               in: .userDomainMask).first!
        return support.appendingPathComponent("Notecove/instances")
    }

    /// Returns all valid (parseable) registry entries, regardless of liveness.
    public func findInstances() throws -> [InstanceInfo] {
        let files: [URL]
        do {
            files = try FileManager.default.contentsOfDirectory(
                at: registryDirectory,
                includingPropertiesForKeys: nil
            ).filter { $0.pathExtension == "json" }
        } catch {
            return []
        }

        var results: [InstanceInfo] = []
        let decoder = JSONDecoder()
        for file in files {
            guard let data = try? Data(contentsOf: file),
                  let info = try? decoder.decode(InstanceInfo.self, from: data) else {
                continue
            }
            results.append(info)
        }
        return results
    }

    /// Returns `true` if the instance's process is alive (kill -0 check).
    public static func isAlive(_ info: InstanceInfo) -> Bool {
        return kill(pid_t(info.pid), 0) == 0
    }

    /// Returns the first live instance matching `profileId`, or nil.
    public func findLiveInstance(profileId: String) throws -> InstanceInfo? {
        let all = try findInstances()
        return all.first { $0.profileId == profileId && Self.isAlive($0) }
    }

    /// Returns ANY live instance (for single-profile setups).
    public func findAnyLiveInstance() throws -> InstanceInfo? {
        let all = try findInstances()
        return all.first { Self.isAlive($0) }
    }
}
