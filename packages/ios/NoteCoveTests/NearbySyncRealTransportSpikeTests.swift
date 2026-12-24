import XCTest
import MultipeerConnectivity
@testable import NoteCove

/// C1 Spike: can two MCPeerSyncSession instances with different displayNames
/// discover and connect to each other within the same iOS Simulator process?
///
/// Expected: peerFound fires within 15 s if same-process Bonjour loopback works.
/// If the test times out, same-process MPC discovery is not supported and we
/// must fall back to C2 (two-simulator xcodebuild coordination).
///
/// These tests are NOT in the normal CI suite because they depend on real MPC
/// transport which is inherently timing-sensitive. Run manually to evaluate
/// feasibility before writing full Phase C integration tests.
final class NearbySyncRealTransportSpikeTests: XCTestCase {

    override func setUp() {
        super.setUp()
        // Allow generous time for MPC peer discovery.
        // Apple docs: discovery can take up to 10-15 s on simulators.
        continueAfterFailure = false
    }

    // MARK: - C1 Spike: same-process peer discovery

    /// Checks that peer-A can discover peer-B when both advertise + browse
    /// for the same service type within the same process.
    func testC1_SameProcessPeerDiscovery() {
        let expectPeerFound = expectation(description: "peer-B found by peer-A")
        expectPeerFound.assertForOverFulfill = false

        let sessionA = MCPeerSyncSession(displayName: "spike-peer-A")
        let sessionB = MCPeerSyncSession(displayName: "spike-peer-B")

        // Both start browsing; we only need A to find B (or vice-versa)
        sessionA.startBrowsing(
            onPeerFound: { peer in
                if peer.id.contains("spike-peer-B") {
                    expectPeerFound.fulfill()
                }
            },
            onPeerLost: { _ in },
            onConnected: { _ in }
        )
        sessionB.startBrowsing(
            onPeerFound: { peer in
                if peer.id.contains("spike-peer-A") {
                    expectPeerFound.fulfill()
                }
            },
            onPeerLost: { _ in },
            onConnected: { _ in }
        )

        wait(for: [expectPeerFound], timeout: 15)

        sessionA.close()
        sessionB.close()
    }

    // MARK: - C1 Spike: same-process connect + data exchange

    /// If C1 discovery works, checks that the two sessions can complete a
    /// full connect-and-exchange cycle using real MCSession.
    func testC1_SameProcessConnectAndExchange() async throws {
        let expectConnected = expectation(description: "mutual connection established")
        expectConnected.expectedFulfillmentCount = 2  // both sides must see connected
        expectConnected.assertForOverFulfill = false

        let expectMessage = expectation(description: "message received on both sides")
        expectMessage.expectedFulfillmentCount = 2

        let sessionA = MCPeerSyncSession(displayName: "spike-peer-A2")
        let sessionB = MCPeerSyncSession(displayName: "spike-peer-B2")

        var connectedPeerIdOnA: String?
        var connectedPeerIdOnB: String?

        // Start browsing on both; A will auto-invite B when found
        sessionA.startBrowsing(
            onPeerFound: { peer in
                if peer.id.contains("spike-peer-B2") {
                    sessionA.invitePeer(id: peer.id)
                }
            },
            onPeerLost: { _ in },
            onConnected: { peerName in
                connectedPeerIdOnA = peerName
                expectConnected.fulfill()
            }
        )
        sessionB.startBrowsing(
            onPeerFound: { _ in },
            onPeerLost: { _ in },
            onConnected: { peerName in
                connectedPeerIdOnB = peerName
                expectConnected.fulfill()
            }
        )

        await fulfillment(of: [expectConnected], timeout: 20)

        XCTAssertNotNil(connectedPeerIdOnA, "sessionA must see the other peer as connected")
        XCTAssertNotNil(connectedPeerIdOnB, "sessionB must see the other peer as connected")

        // Exchange a ping/pong message
        let pingData = Data("ping".utf8)
        let pongData = Data("pong".utf8)

        sessionB.onMessage { data in
            if data == pingData {
                Task {
                    try? await sessionB.sendMessage(pongData)
                    expectMessage.fulfill()
                }
            }
        }
        sessionA.onMessage { data in
            if data == pongData {
                expectMessage.fulfill()
            }
        }
        try await sessionA.sendMessage(pingData)

        await fulfillment(of: [expectMessage], timeout: 15)

        sessionA.close()
        sessionB.close()
    }
}
