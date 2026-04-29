/// Package-level service registry. The iOS app target sets `service` at launch
/// so that intent `perform()` bodies can reach the CRDT/database layer without
/// importing app-target types.
public enum IntentDependencies {
    // Write-once at app launch; never mutated during normal operation.
    nonisolated(unsafe) public static var service: (any IntentServiceProtocol)?
}
