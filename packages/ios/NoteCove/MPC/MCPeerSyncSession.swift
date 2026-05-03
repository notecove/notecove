import Foundation
import MultipeerConnectivity

private let serviceType = "notecove-sync"

/// MultipeerConnectivity transport wrapping MCNearbyServiceAdvertiser/Browser + MCSession.
/// Implements PeerSyncSession so PeerSyncCoordinator can use real hardware transport.
final class MCPeerSyncSession: NSObject, PeerSyncSession, MCSessionDelegate,
    MCNearbyServiceAdvertiserDelegate, MCNearbyServiceBrowserDelegate, @unchecked Sendable {

    private let localPeer: MCPeerID
    private var mcSession: MCSession?
    private var advertiser: MCNearbyServiceAdvertiser?
    private var browser: MCNearbyServiceBrowser?
    private var messageHandler: (@Sendable (Data) -> Void)?
    private var connectedPeer: MCPeerID?
    private var invitationHandler: ((Bool, MCSession?) -> Void)?
    private var onConnected: (() -> Void)?

    private(set) var closed = false
    private let lock = NSLock()

    init(displayName: String) {
        self.localPeer = MCPeerID(displayName: displayName)
        super.init()
    }

    func onMessage(_ handler: @escaping @Sendable (Data) -> Void) {
        lock.withLock { messageHandler = handler }
    }

    func close() {
        lock.withLock {
            closed = true
            advertiser?.stopAdvertisingPeer()
            browser?.stopBrowsingForPeers()
            mcSession?.disconnect()
            advertiser = nil
            browser = nil
            mcSession = nil
        }
    }

    func sendMessage(_ data: Data) async throws {
        guard !closed else { throw PeerSyncError.sessionClosed }
        guard let session = lock.withLock({ mcSession }),
              let peer = lock.withLock({ connectedPeer }),
              session.connectedPeers.contains(peer) else {
            throw PeerSyncError.sessionClosed
        }
        try session.send(data, toPeers: [peer], with: .reliable)
    }

    // MARK: - Start Advertising / Browsing

    /// Start advertising and browsing. Call before run().
    func startDiscovery(onConnected: @escaping () -> Void) {
        lock.withLock { self.onConnected = onConnected }
        let session = MCSession(peer: localPeer, securityIdentity: nil, encryptionPreference: .required)
        session.delegate = self
        lock.withLock { mcSession = session }

        let adv = MCNearbyServiceAdvertiser(peer: localPeer, discoveryInfo: nil, serviceType: serviceType)
        adv.delegate = self
        adv.startAdvertisingPeer()

        let br = MCNearbyServiceBrowser(peer: localPeer, serviceType: serviceType)
        br.delegate = self
        br.startBrowsingForPeers()

        lock.withLock {
            advertiser = adv
            browser = br
        }
    }

    // MARK: - MCSessionDelegate

    func session(_ session: MCSession, peer peerID: MCPeerID, didChange state: MCSessionState) {
        switch state {
        case .connected:
            lock.withLock { connectedPeer = peerID }
            let handler = lock.withLock { onConnected }
            handler?()
        case .notConnected:
            let wasClosed = lock.withLock { closed }
            if !wasClosed { close() }
        default:
            break
        }
    }

    func session(_ session: MCSession, didReceive data: Data, fromPeer peerID: MCPeerID) {
        let handler = lock.withLock { messageHandler }
        handler?(data)
    }

    func session(_ session: MCSession, didReceive stream: InputStream, withName streamName: String, fromPeer peerID: MCPeerID) {}
    func session(_ session: MCSession, didStartReceivingResourceWithName resourceName: String, fromPeer peerID: MCPeerID, with progress: Progress) {}
    func session(_ session: MCSession, didFinishReceivingResourceWithName resourceName: String, fromPeer peerID: MCPeerID, at localURL: URL?, withError error: Error?) {}

    // MARK: - MCNearbyServiceAdvertiserDelegate

    func advertiser(_ advertiser: MCNearbyServiceAdvertiser, didReceiveInvitationFromPeer peerID: MCPeerID, withContext context: Data?, invitationHandler: @escaping (Bool, MCSession?) -> Void) {
        lock.withLock {
            connectedPeer = peerID
            self.invitationHandler = invitationHandler
        }
        invitationHandler(true, lock.withLock { mcSession })
    }

    func advertiser(_ advertiser: MCNearbyServiceAdvertiser, didNotStartAdvertisingPeer error: Error) {
        NSLog("[MCPeerSyncSession] Failed to start advertising: \(error)")
    }

    // MARK: - MCNearbyServiceBrowserDelegate

    func browser(_ browser: MCNearbyServiceBrowser, foundPeer peerID: MCPeerID, withDiscoveryInfo info: [String: String]?) {
        guard let session = lock.withLock({ mcSession }) else { return }
        let alreadyConnected = lock.withLock { connectedPeer != nil }
        guard !alreadyConnected else { return }
        browser.invitePeer(peerID, to: session, withContext: nil, timeout: 30)
    }

    func browser(_ browser: MCNearbyServiceBrowser, lostPeer peerID: MCPeerID) {}

    func browser(_ browser: MCNearbyServiceBrowser, didNotStartBrowsingForPeers error: Error) {
        NSLog("[MCPeerSyncSession] Failed to start browsing: \(error)")
    }
}
