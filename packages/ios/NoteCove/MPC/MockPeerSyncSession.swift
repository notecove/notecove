import Foundation

// MARK: - MockPeerSyncSession

/// In-process paired transport for testing.
/// Messages sent on one side are buffered until the peer registers its onMessage handler,
/// then delivered asynchronously — matching real MCSession semantics.
final class MockPeerSyncSession: PeerSyncSession, @unchecked Sendable {
    private var handler: (@Sendable (Data) -> Void)?
    private var buffered: [Data] = []
    private var closeHandlers: [@Sendable () -> Void] = []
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
        let pending: [Data] = lock.withLock {
            self.handler = handler
            let p = self.buffered
            self.buffered = []
            return p
        }
        for msg in pending { handler(msg) }
    }

    func onClose(_ handler: @escaping @Sendable () -> Void) {
        lock.withLock { closeHandlers.append(handler) }
    }

    func sendMessage(_ data: Data) async throws {
        let isClosed = lock.withLock { closed }
        if isClosed { throw PeerSyncError.sessionClosed }
        await Task.yield()
        guard let peer = lock.withLock({ self.peer }) else { return }
        peer.deliver(data)
    }

    private func deliver(_ data: Data) {
        let h: (@Sendable (Data) -> Void)? = lock.withLock {
            if let handler = self.handler { return handler }
            self.buffered.append(data)
            return nil
        }
        if let h { h(data) }
    }

    func close() {
        let handlers: [@Sendable () -> Void] = lock.withLock {
            guard !closed else { return [] }
            closed = true
            let h = closeHandlers
            closeHandlers = []
            return h
        }
        handlers.forEach { $0() }
    }
}

// MARK: - MockDiscoverySession

/// Controllable discovery session for unit testing NearbySyncManager.
/// Tests drive peer discovery and connection via simulate* methods.
final class MockDiscoverySession: PeerDiscoverySession, @unchecked Sendable {
    private let lock = NSLock()

    // PeerDiscoverySession callbacks
    private var onPeerFoundHandler: (@Sendable (DiscoveredPeer) -> Void)?
    private var onPeerLostHandler: (@Sendable (String) -> Void)?
    private var onConnectedHandler: (@Sendable (String) -> Void)?

    // PeerSyncSession (message exchange — backed by an inner MockPeerSyncSession)
    private let inner: MockPeerSyncSession
    private(set) var closed = false

    // Observable for tests
    var invitedPeerId: String?
    var stopBrowsingCalled = false
    var startBrowsingCalled = false

    init(inner: MockPeerSyncSession = MockPeerSyncSession()) {
        self.inner = inner
    }

    // MARK: - PeerDiscoverySession

    func startBrowsing(
        onPeerFound: @escaping @Sendable (DiscoveredPeer) -> Void,
        onPeerLost: @escaping @Sendable (String) -> Void,
        onConnected: @escaping @Sendable (String) -> Void
    ) {
        lock.withLock {
            self.onPeerFoundHandler = onPeerFound
            self.onPeerLostHandler = onPeerLost
            self.onConnectedHandler = onConnected
            self.startBrowsingCalled = true
        }
    }

    func invitePeer(id: String) {
        lock.withLock { self.invitedPeerId = id }
    }

    func stopBrowsing() {
        lock.withLock { self.stopBrowsingCalled = true }
    }

    // MARK: - PeerSyncSession (delegates to inner)

    func onMessage(_ handler: @escaping @Sendable (Data) -> Void) {
        inner.onMessage(handler)
    }

    func onClose(_ handler: @escaping @Sendable () -> Void) {
        inner.onClose(handler)
    }

    func sendMessage(_ data: Data) async throws {
        try await inner.sendMessage(data)
    }

    func close() {
        lock.withLock { self.closed = true }
        inner.close()
    }

    // MARK: - Test helpers

    func simulatePeerFound(_ peer: DiscoveredPeer) {
        let h = lock.withLock { onPeerFoundHandler }
        h?(peer)
    }

    func simulatePeerLost(id: String) {
        let h = lock.withLock { onPeerLostHandler }
        h?(id)
    }

    func simulateConnected(peerName: String) {
        let h = lock.withLock { onConnectedHandler }
        h?(peerName)
    }
}
