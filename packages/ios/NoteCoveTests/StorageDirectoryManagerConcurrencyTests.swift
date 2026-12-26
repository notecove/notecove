import XCTest
@testable import NoteCove

/// Regression guard for the nonisolated(unsafe) `sharedForCRDT` escape hatch that
/// IntentService relies on to reach StorageDirectoryManager without a MainActor hop.
///
/// `StorageDirectoryManager.shared` itself cannot be marked `nonisolated(unsafe)`: its
/// init is @MainActor-isolated (it starts a Timer and touches other main-actor state),
/// so the static let's initializer expression fails to typecheck as nonisolated.
/// `sharedForCRDT` is the already-established substitute (set once in init() before any
/// concurrent use) — this test fixes that invariant in place: the class deliberately is
/// NOT @MainActor, so the body below runs in a plain nonisolated async context.
final class StorageDirectoryManagerConcurrencyTests: XCTestCase {
    func test_sharedForCRDT_reachableWithoutMainActorHop_andMatchesShared() async {
        // Nonisolated access -- no `await`, no MainActor.run.
        let viaCRDT = StorageDirectoryManager.sharedForCRDT
        XCTAssertNotNil(viaCRDT)
        _ = viaCRDT?.concurrentActiveDirectory
        _ = viaCRDT?.concurrentRegisteredDirectories

        let viaShared = await MainActor.run { StorageDirectoryManager.shared }
        XCTAssertTrue(viaCRDT === viaShared)
    }
}
