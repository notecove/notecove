import Foundation
import MultipeerConnectivity

private let serviceType = "notecove-sync"

/// MultipeerConnectivity transport implementing both PeerDiscoverySession (discovery + invitation)
/// and PeerSyncSession (data exchange after connection).
/// The same object handles both phases, so NearbySyncManager can use it throughout the session.
final class MCPeerSyncSession: NSObject, PeerDiscoverySession, MCSessionDelegate,
    MCNearbyServiceAdvertiserDelegate, MCNearbyServiceBrowserDelegate, @unchecked Sendable {

    private let localPeer: MCPeerID
    private var mcSession: MCSession?
    private var advertiser: MCNearbyServiceAdvertiser?
    private var browser: MCNearbyServiceBrowser?
    private var messageHandler: (@Sendable (Data) -> Void)?
    private var messageBuffer: [Data] = []
    private var closeHandlers: [@Sendable () -> Void] = []
    private var connectedPeer: MCPeerID?
    private var onConnectedHandler: (@Sendable (String) -> Void)?
    private var onPeerFoundHandler: (@Sendable (DiscoveredPeer) -> Void)?
    private var onPeerLostHandler: (@Sendable (String) -> Void)?
    /// Peers discovered by the browser, keyed by displayName.
    /// MCPeerID uses object identity, so we must pass the exact instance from foundPeer:withDiscoveryInfo:.
    private var discoveredPeers: [String: MCPeerID] = [:]

    private(set) var closed = false
    private let lock = NSLock()

    init(displayName: String) {
        self.localPeer = MCPeerID(displayName: displayName)
        super.init()
    }

    func onMessage(_ handler: @escaping @Sendable (Data) -> Void) {
        let buffered: [Data] = lock.withLock {
            messageHandler = handler
            let b = messageBuffer
            messageBuffer = []
            return b
        }
        for data in buffered { handler(data) }
    }

    func onClose(_ handler: @escaping @Sendable () -> Void) {
        lock.withLock { closeHandlers.append(handler) }
    }

    func close() {
        let handlers: [@Sendable () -> Void] = lock.withLock {
            guard !closed else { return [] }
            closed = true
            advertiser?.stopAdvertisingPeer()
            browser?.stopBrowsingForPeers()
            mcSession?.disconnect()
            advertiser = nil
            browser = nil
            mcSession = nil
            discoveredPeers.removeAll()
            messageBuffer.removeAll()
            let h = closeHandlers
            closeHandlers = []
            return h
        }
        handlers.forEach { $0() }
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
        }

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

    func invitePeer(id: String) {
        guard let session = lock.withLock({ mcSession }),
              let br = lock.withLock({ browser }),
              let peer = lock.withLock({ discoveredPeers[id] }) else { return }
        br.invitePeer(peer, to: session, withContext: nil, timeout: 30)
    }

    func stopBrowsing() {
        lock.withLock {
            advertiser?.stopAdvertisingPeer()
            browser?.stopBrowsingForPeers()
            advertiser = nil
            browser = nil
        }
    }

    // MARK: - MCSessionDelegate

    func session(_ session: MCSession, peer peerID: MCPeerID, didChange state: MCSessionState) {
        switch state {
        case .connected:
            lock.withLock { connectedPeer = peerID }
            let handler = lock.withLock { onConnectedHandler }
            handler?(peerID.displayName)
        case .notConnected:
            let wasClosed = lock.withLock { closed }
            if !wasClosed { close() }
        default:
            break
        }
    }

    func session(_ session: MCSession, didReceive data: Data, fromPeer peerID: MCPeerID) {
        let handler: (@Sendable (Data) -> Void)? = lock.withLock {
            if let h = messageHandler { return h }
            messageBuffer.append(data)
            return nil
        }
        handler?(data)
    }

    func session(_ session: MCSession, didReceive stream: InputStream, withName streamName: String, fromPeer peerID: MCPeerID) {}
    func session(_ session: MCSession, didStartReceivingResourceWithName resourceName: String, fromPeer peerID: MCPeerID, with progress: Progress) {}
    func session(_ session: MCSession, didFinishReceivingResourceWithName resourceName: String, fromPeer peerID: MCPeerID, at localURL: URL?, withError error: Error?) {}

    // MARK: - MCNearbyServiceAdvertiserDelegate

    func advertiser(_ advertiser: MCNearbyServiceAdvertiser, didReceiveInvitationFromPeer peerID: MCPeerID, withContext context: Data?, invitationHandler: @escaping (Bool, MCSession?) -> Void) {
        let (accept, session) = lock.withLock { () -> (Bool, MCSession?) in
            // Reject duplicate invitations while already connected or closed.
            guard connectedPeer == nil, !closed else { return (false, nil) }
            connectedPeer = peerID
            return (true, mcSession)
        }
        invitationHandler(accept, accept ? session : nil)
    }

    func advertiser(_ advertiser: MCNearbyServiceAdvertiser, didNotStartAdvertisingPeer error: Error) {
        NSLog("[MCPeerSyncSession] Failed to start advertising: \(error)")
    }

    // MARK: - MCNearbyServiceBrowserDelegate

    func browser(_ browser: MCNearbyServiceBrowser, foundPeer peerID: MCPeerID, withDiscoveryInfo info: [String: String]?) {
        lock.withLock { discoveredPeers[peerID.displayName] = peerID }
        let peer = DiscoveredPeer(id: peerID.displayName, displayName: peerID.displayName)
        let handler = lock.withLock { onPeerFoundHandler }
        handler?(peer)
    }

    func browser(_ browser: MCNearbyServiceBrowser, lostPeer peerID: MCPeerID) {
        lock.withLock { discoveredPeers.removeValue(forKey: peerID.displayName) }
        let handler = lock.withLock { onPeerLostHandler }
        handler?(peerID.displayName)
    }

    func browser(_ browser: MCNearbyServiceBrowser, didNotStartBrowsingForPeers error: Error) {
        NSLog("[MCPeerSyncSession] Failed to start browsing: \(error)")
    }
}
