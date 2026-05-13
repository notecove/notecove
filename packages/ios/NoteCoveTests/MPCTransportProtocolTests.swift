import XCTest
@testable import NoteCove

// MARK: - MockMPCTransport

/// Test double conforming to MPCTransport for unit tests
@MainActor
final class MockMPCTransport: MPCTransport {
    weak var delegate: (any MPCTransportDelegate)?

    var sentMessages: [MPCSyncMessage] = []
    private(set) var startCallCount = 0
    private(set) var stopCallCount = 0
    private(set) var lastServiceType: String?
    private(set) var lastDisplayName: String?
    var shouldThrowOnSend = false

    func start(serviceType: String, displayName: String) {
        startCallCount += 1
        lastServiceType = serviceType
        lastDisplayName = displayName
    }

    func stop() {
        stopCallCount += 1
    }

    func sendMessage(_ message: MPCSyncMessage) throws {
        if shouldThrowOnSend {
            throw MockMPCTransportError.sendFailed
        }
        sentMessages.append(message)
    }

    /// Simulate receiving a message from the peer (drives delegate)
    func simulateReceive(_ message: MPCSyncMessage) {
        delegate?.transport(self, didReceiveMessage: message)
    }

    func simulatePeerConnected(_ peerId: String) {
        delegate?.transport(self, peerDidConnect: peerId)
    }

    func simulatePeerDisconnected(_ peerId: String) {
        delegate?.transport(self, peerDidDisconnect: peerId)
    }

    func simulateNoPeers() {
        delegate?.transportDidFindNoPeers(self)
    }

    enum MockMPCTransportError: Error {
        case sendFailed
    }
}

// MARK: - Tests

@MainActor
final class MPCTransportProtocolTests: XCTestCase {

    var mock: MockMPCTransport!

    override func setUp() async throws {
        try await super.setUp()
        mock = MockMPCTransport()
    }

    // MARK: - Protocol Conformance

    func testMockConformsToMPCTransport() {
        let transport: any MPCTransport = MockMPCTransport()
        XCTAssertNotNil(transport)
    }

    // MARK: - Start / Stop

    func testStartPassesServiceTypeAndDisplayName() {
        mock.start(serviceType: "nc-abc123def456", displayName: "My iPhone")
        XCTAssertEqual(mock.startCallCount, 1)
        XCTAssertEqual(mock.lastServiceType, "nc-abc123def456")
        XCTAssertEqual(mock.lastDisplayName, "My iPhone")
    }

    func testStopCallCount() {
        mock.start(serviceType: "nc-abc", displayName: "dev")
        mock.stop()
        XCTAssertEqual(mock.stopCallCount, 1)
    }

    // MARK: - Send

    func testSendMessageRecordsMessages() throws {
        let msg = MPCSyncMessage.syncComplete
        try mock.sendMessage(msg)
        XCTAssertEqual(mock.sentMessages, [msg])
    }

    func testSendMultipleMessages() throws {
        let msgs: [MPCSyncMessage] = [
            .handshake(instanceId: "i1", profileId: "p1", protocolVersion: 1),
            .watermarks([]),
            .syncComplete
        ]
        for msg in msgs {
            try mock.sendMessage(msg)
        }
        XCTAssertEqual(mock.sentMessages, msgs)
    }

    func testSendThrowsWhenConfigured() {
        mock.shouldThrowOnSend = true
        XCTAssertThrowsError(try mock.sendMessage(.syncComplete))
    }

    // MARK: - Delegate: didReceiveMessage

    func testDelegateReceivesMessage() {
        let delegate = CapturingDelegate()
        mock.delegate = delegate

        mock.simulateReceive(.syncComplete)

        XCTAssertEqual(delegate.receivedMessages, [.syncComplete])
    }

    func testDelegateReceivesCorrectMessageType() {
        let delegate = CapturingDelegate()
        mock.delegate = delegate

        let watermarks = [ActivityWatermark(filename: "p.i.123.log", lineCount: 5)]
        let msg = MPCSyncMessage.watermarks(watermarks)
        mock.simulateReceive(msg)

        XCTAssertEqual(delegate.receivedMessages.count, 1)
        XCTAssertEqual(delegate.receivedMessages.first, msg)
    }

    func testDelegateReceivesMultipleMessages() {
        let delegate = CapturingDelegate()
        mock.delegate = delegate

        let msgs: [MPCSyncMessage] = [
            .handshake(instanceId: "i", profileId: "p", protocolVersion: 1),
            .pollingGroupItems([ItemRef(itemType: "note", itemId: "n1")]),
            .syncComplete
        ]
        for msg in msgs {
            mock.simulateReceive(msg)
        }
        XCTAssertEqual(delegate.receivedMessages, msgs)
    }

    // MARK: - Delegate: peer connected / disconnected

    func testDelegatePeerConnected() {
        let delegate = CapturingDelegate()
        mock.delegate = delegate

        mock.simulatePeerConnected("peer-abc")
        XCTAssertEqual(delegate.connectedPeers, ["peer-abc"])
    }

    func testDelegatePeerDisconnected() {
        let delegate = CapturingDelegate()
        mock.delegate = delegate

        mock.simulatePeerDisconnected("peer-xyz")
        XCTAssertEqual(delegate.disconnectedPeers, ["peer-xyz"])
    }

    func testDelegateNoPeers() {
        let delegate = CapturingDelegate()
        mock.delegate = delegate

        mock.simulateNoPeers()
        XCTAssertTrue(delegate.noPeersCalled)
    }

    // MARK: - Weak delegate reference

    func testDelegateIsHeldWeakly() {
        var delegate: CapturingDelegate? = CapturingDelegate()
        mock.delegate = delegate
        XCTAssertNotNil(mock.delegate)
        delegate = nil
        XCTAssertNil(mock.delegate, "Delegate should be held weakly")
    }
}

// MARK: - CapturingDelegate helper

@MainActor
private final class CapturingDelegate: MPCTransportDelegate {
    var receivedMessages: [MPCSyncMessage] = []
    var connectedPeers: [String] = []
    var disconnectedPeers: [String] = []
    var noPeersCalled = false

    func transport(_ transport: any MPCTransport, didReceiveMessage message: MPCSyncMessage) {
        receivedMessages.append(message)
    }

    func transport(_ transport: any MPCTransport, peerDidConnect peerId: String) {
        connectedPeers.append(peerId)
    }

    func transport(_ transport: any MPCTransport, peerDidDisconnect peerId: String) {
        disconnectedPeers.append(peerId)
    }

    func transportDidFindNoPeers(_ transport: any MPCTransport) {
        noPeersCalled = true
    }
}
