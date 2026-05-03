import Foundation

/// In-process paired transport for testing.
/// Messages sent on one are delivered to the other's handler asynchronously.
final class MockPeerSyncSession: PeerSyncSession, @unchecked Sendable {
    private var handler: (@Sendable (Data) -> Void)?
    private weak var peer: MockPeerSyncSession?
    private(set) var closed = false
    private let lock = NSLock()

    static func createPair() -> (MockPeerSyncSession, MockPeerSyncSession) {
        let a = MockPeerSyncSession()
        let b = MockPeerSyncSession()
        a.peer = b
        b.peer = a
        return (a, b)
    }

    func onMessage(_ handler: @escaping @Sendable (Data) -> Void) {
        lock.withLock { self.handler = handler }
    }

    func sendMessage(_ data: Data) async throws {
        let isClosed = lock.withLock { closed }
        if isClosed { throw PeerSyncError.sessionClosed }
        // Deliver asynchronously so both sides can set up before messages arrive
        await Task.yield()
        let peer = lock.withLock { self.peer }
        let peerHandler = peer?.lock.withLock { peer?.handler }
        peerHandler?(data)
    }

    func close() {
        lock.withLock { closed = true }
    }
}
