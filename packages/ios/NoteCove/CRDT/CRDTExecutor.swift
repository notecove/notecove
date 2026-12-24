import Foundation

/// Serial executor that binds the CRDTManager actor to a dedicated DispatchQueue.
///
/// All CRDTManager actor methods run on this queue, which ensures:
///   1. JSContext is never accessed from multiple threads concurrently.
///   2. The @convention(block) file I/O callbacks registered in CRDTManager+FileIO
///      are invoked synchronously from within bridge.invokeMethod() — and since
///      invokeMethod() is called from within the actor, those callbacks also run
///      on this queue, automatically serialized.
///   3. Swift 6.0 strict concurrency enforces this at compile time: any code that
///      touches actor-isolated CRDTManager state is guaranteed to be on this queue.
///
/// Usage: CRDTManager declares `nonisolated var unownedExecutor` pointing here,
/// which Swift's runtime uses to route all actor-isolated calls to this queue.
///
/// Design verified by TLA+ model in packages/ios/formal/CRDTActorModel.tla.
final class CRDTExecutor: SerialExecutor {

    static let shared = CRDTExecutor()

    /// The dedicated serial queue for all CRDT/JSContext operations.
    /// Exposed internally so callers (e.g., ActivityMonitor) can dispatch directly.
    let queue = DispatchQueue(label: "com.notecove.crdt", qos: .userInitiated)

    private init() {}

    func enqueue(_ job: consuming ExecutorJob) {
        let unowned = UnownedJob(job)
        queue.async {
            unowned.runSynchronously(on: self.asUnownedSerialExecutor())
        }
    }

    func asUnownedSerialExecutor() -> UnownedSerialExecutor {
        UnownedSerialExecutor(ordinary: self)
    }
}
