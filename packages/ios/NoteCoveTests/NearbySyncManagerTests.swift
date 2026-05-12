import XCTest
@testable import NoteCove

@MainActor
final class NearbySyncManagerTests: XCTestCase {
    var mockSession: MockDiscoverySession!
    var manager: NearbySyncManager!

    override func setUp() {
        super.setUp()
        mockSession = MockDiscoverySession()
        manager = NearbySyncManager(
            makeDiscoverySession: { [unowned self] _ in self.mockSession },
            discoveryTimeout: .seconds(60)  // long timeout so it doesn't fire during tests
        )
    }

    override func tearDown() {
        manager.stopDiscovery()
        super.tearDown()
    }

    // MARK: - Initial state

    func testInitialStateIsIdle() {
        XCTAssertEqual(manager.syncState, .idle)
        XCTAssertTrue(manager.discoveredPeers.isEmpty)
        XCTAssertFalse(manager.isSyncing)
    }

    // MARK: - Discovery

    func testStartDiscoverySetsDiscoveringState() {
        manager.startDiscovery()
        XCTAssertEqual(manager.syncState, .discovering)
        XCTAssertTrue(manager.isSyncing)
    }

    func testStartDiscoveryCallsStartBrowsing() {
        manager.startDiscovery()
        XCTAssertTrue(mockSession.startBrowsingCalled)
    }

    func testStartDiscoveryIgnoredIfNotIdle() {
        manager.startDiscovery()
        manager.startDiscovery()  // second call should be ignored
        XCTAssertEqual(manager.syncState, .discovering)
    }

    // MARK: - Peer list updates

    func testPeerAppearsInListWhenFound() async {
        manager.startDiscovery()
        let peer = DiscoveredPeer(id: "device-1", displayName: "iPhone")
        mockSession.simulatePeerFound(peer)
        await Task.yield()
        await Task.yield()
        XCTAssertEqual(manager.discoveredPeers, [peer])
    }

    func testDuplicatePeerNotAddedTwice() async {
        manager.startDiscovery()
        let peer = DiscoveredPeer(id: "device-1", displayName: "iPhone")
        mockSession.simulatePeerFound(peer)
        mockSession.simulatePeerFound(peer)
        await Task.yield()
        await Task.yield()
        XCTAssertEqual(manager.discoveredPeers.count, 1)
    }

    func testPeerRemovedFromListWhenLost() async {
        manager.startDiscovery()
        let peer = DiscoveredPeer(id: "device-1", displayName: "iPhone")
        mockSession.simulatePeerFound(peer)
        await Task.yield()
        await Task.yield()
        mockSession.simulatePeerLost(id: "device-1")
        await Task.yield()
        await Task.yield()
        XCTAssertTrue(manager.discoveredPeers.isEmpty)
    }

    func testMultiplePeersInList() async {
        manager.startDiscovery()
        let peer1 = DiscoveredPeer(id: "device-1", displayName: "iPhone")
        let peer2 = DiscoveredPeer(id: "device-2", displayName: "iPad")
        mockSession.simulatePeerFound(peer1)
        mockSession.simulatePeerFound(peer2)
        await Task.yield()
        await Task.yield()
        XCTAssertEqual(manager.discoveredPeers.count, 2)
    }

    // MARK: - Peer invitation

    func testInvitePeerSetsConnectingState() {
        manager.startDiscovery()
        let peer = DiscoveredPeer(id: "device-1", displayName: "iPad")
        manager.invitePeer(peer)
        XCTAssertEqual(manager.syncState, .connecting(peerName: "iPad"))
    }

    func testInvitePeerCallsSessionInvite() {
        manager.startDiscovery()
        let peer = DiscoveredPeer(id: "device-1", displayName: "iPad")
        manager.invitePeer(peer)
        XCTAssertEqual(mockSession.invitedPeerId, "device-1")
    }

    func testInvitePeerIgnoredIfNotDiscovering() {
        // manager is idle — invitePeer should be ignored
        let peer = DiscoveredPeer(id: "device-1", displayName: "iPad")
        manager.invitePeer(peer)
        XCTAssertEqual(manager.syncState, .idle)
    }

    // MARK: - Inbound connection (receiving side)

    func testInboundConnectionTransitionsToConnecting() async {
        manager.startDiscovery()
        mockSession.simulateConnected(peerName: "MacBook Pro")
        await Task.yield()
        await Task.yield()
        XCTAssertEqual(manager.syncState, .connecting(peerName: "MacBook Pro"))
    }

    // MARK: - Stop discovery

    func testStopDiscoverySetsIdleState() {
        manager.startDiscovery()
        manager.stopDiscovery()
        XCTAssertEqual(manager.syncState, .idle)
    }

    func testStopDiscoveryClearsPeerList() async {
        manager.startDiscovery()
        let peer = DiscoveredPeer(id: "device-1", displayName: "iPhone")
        mockSession.simulatePeerFound(peer)
        await Task.yield()
        await Task.yield()
        manager.stopDiscovery()
        XCTAssertTrue(manager.discoveredPeers.isEmpty)
    }

    func testStopDiscoveryCallsStopBrowsing() {
        manager.startDiscovery()
        manager.stopDiscovery()
        XCTAssertTrue(mockSession.stopBrowsingCalled)
    }

    // MARK: - Timeout

    func testTimeoutSetsNoPeersFoundState() async {
        let fastManager = NearbySyncManager(
            makeDiscoverySession: { [unowned self] _ in self.mockSession },
            discoveryTimeout: .milliseconds(100)
        )
        fastManager.startDiscovery()
        // Wait longer than the 100ms timeout
        try? await Task.sleep(for: .milliseconds(300))
        XCTAssertEqual(fastManager.syncState, .failed(.noPeersFound))
    }

    func testTimeoutCancelledWhenPeerFound() async {
        let fastManager = NearbySyncManager(
            makeDiscoverySession: { [unowned self] _ in self.mockSession },
            discoveryTimeout: .milliseconds(100)
        )
        fastManager.startDiscovery()
        // Find a peer immediately — should cancel the timeout
        let peer = DiscoveredPeer(id: "device-1", displayName: "iPhone")
        mockSession.simulatePeerFound(peer)
        await Task.yield()
        await Task.yield()
        // Wait longer than the 100ms timeout
        try? await Task.sleep(for: .milliseconds(300))
        // Should still be discovering (timeout was cancelled)
        XCTAssertNotEqual(fastManager.syncState, .failed(.noPeersFound))
        fastManager.stopDiscovery()
    }

    // MARK: - Concurrent connection guard (BUG-3)

    func testSecondConnectionWhileProtocolRunningClosesSession() async {
        manager.startDiscovery()

        // First connection — synchronously sets isProtocolRunning = true within the main-actor task
        mockSession.simulateConnected(peerName: "MacBook Pro")
        await Task.yield()
        await Task.yield()

        // Second connection fires while protocol is already running
        mockSession.simulateConnected(peerName: "iPhone")
        await Task.yield()
        await Task.yield()

        // The session should have been explicitly closed rather than silently dropped
        XCTAssertTrue(mockSession.closed)
    }

    // MARK: - isSyncing

    func testIsSyncingFalseWhenIdle() {
        XCTAssertFalse(manager.isSyncing)
    }

    func testIsSyncingTrueWhenDiscovering() {
        manager.startDiscovery()
        XCTAssertTrue(manager.isSyncing)
    }

    func testIsSyncingFalseWhenDone() {
        // Synthesise done state by force-setting via stopDiscovery then checking baseline
        manager.startDiscovery()
        XCTAssertTrue(manager.isSyncing)
        manager.stopDiscovery()
        XCTAssertFalse(manager.isSyncing)
    }
}
