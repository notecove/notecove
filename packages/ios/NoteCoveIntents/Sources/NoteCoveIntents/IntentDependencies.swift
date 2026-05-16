import os.log

private let depLogger = Logger(subsystem: "io.notecove.NoteCoveMacShortcuts", category: "IntentDependencies")

/// Package-level service registry. The iOS app target sets `service` at launch
/// so that intent `perform()` bodies can reach the CRDT/database layer without
/// importing app-target types.
public enum IntentDependencies {
    // Write-once at app launch; never mutated during normal operation.
    nonisolated(unsafe) public static var service: (any IntentServiceProtocol)?

    /// Optional async hook for platforms (macOS companion) that need lazy initialization.
    /// Called by resolveService() when service is nil before a perform() invocation.
    nonisolated(unsafe) public static var ensureService: (() async -> Void)?

    /// Returns the service, calling ensureService() first if service is nil.
    /// Throws serviceUnavailable if the service remains nil after initialization.
    public static func resolveService() async throws -> any IntentServiceProtocol {
        depLogger.info("resolveService: service=\(service != nil ? "set" : "nil"), ensureService=\(ensureService != nil ? "set" : "nil")")
        if service == nil {
            await ensureService?()
            depLogger.info("resolveService: after ensureService, service=\(service != nil ? "set" : "nil")")
        }
        guard let s = service else {
            depLogger.error("resolveService: throwing serviceUnavailable")
            throw IntentError.serviceUnavailable
        }
        return s
    }
}
