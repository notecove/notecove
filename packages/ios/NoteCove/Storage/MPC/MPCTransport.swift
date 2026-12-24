// MARK: - MPCTransport

/// Abstracts Multipeer Connectivity transport for unit-testability
@MainActor
protocol MPCTransport: AnyObject {
    var delegate: (any MPCTransportDelegate)? { get set }
    func start(serviceType: String, displayName: String)
    func stop()
    func sendMessage(_ message: MPCSyncMessage) throws
}

// MARK: - MPCTransportDelegate

@MainActor
protocol MPCTransportDelegate: AnyObject {
    func transport(_ transport: any MPCTransport, didReceiveMessage message: MPCSyncMessage)
    func transport(_ transport: any MPCTransport, peerDidConnect peerId: String)
    func transport(_ transport: any MPCTransport, peerDidDisconnect peerId: String)
    func transportDidFindNoPeers(_ transport: any MPCTransport)
}
