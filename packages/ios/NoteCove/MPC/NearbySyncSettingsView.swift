import SwiftUI

/// Settings screen for Nearby Sync (MPC peer-to-peer sync).
/// Accessible from the main Settings view.
struct NearbySyncSettingsView: View {
    @StateObject private var coordinator = NearbySyncManager.shared
    @State private var showingApproval = false
    @State private var pendingPeerInfo: PeerInfo?

    var body: some View {
        List {
            Section {
                syncContent
            } header: {
                Text("Nearby Sync")
            } footer: {
                Text("Syncs notes and tasks directly with nearby devices over Wi-Fi or Bluetooth without iCloud.")
                    .font(.caption)
            }

            Section(header: Text("Trusted Devices").foregroundStyle(.ncSecondary)) {
                if coordinator.trustedPeers.isEmpty {
                    Text("No trusted devices yet.")
                        .foregroundColor(.ncSecondary)
                        .font(.subheadline)
                } else {
                    ForEach(coordinator.trustedPeers, id: \.instanceId) { peer in
                        TrustedPeerRow(peer: peer)
                    }
                    .onDelete { indices in
                        coordinator.removeTrustedPeers(at: indices)
                    }
                }
            }
        }
        .navigationTitle("Nearby Sync")
        .sheet(isPresented: $showingApproval) {
            if let info = pendingPeerInfo {
                PeerApprovalView(peerInfo: info) { approved in
                    coordinator.resolveApproval(approved)
                    showingApproval = false
                    pendingPeerInfo = nil
                }
            }
        }
        .onReceive(coordinator.approvalRequest) { info in
            pendingPeerInfo = info
            showingApproval = true
        }
        .onAppear { coordinator.loadTrustedPeers() }
    }

    @ViewBuilder
    private var syncContent: some View {
        switch coordinator.syncState {
        case .idle:
            Button(action: { coordinator.startDiscovery() }) {
                Label("Start Nearby Sync", systemImage: "antenna.radiowaves.left.and.right")
            }
            .accessibilityIdentifier("Start Nearby Sync")

        case .discovering:
            HStack {
                ProgressView()
                    .scaleEffect(0.8)
                Text("Looking for nearby devices…")
                    .foregroundColor(.ncSecondary)
                    .font(.subheadline)
                Spacer()
            }
            if coordinator.discoveredPeers.isEmpty {
                Text("No devices found yet — make sure both devices are on the same network and have Nearby Sync open.")
                    .font(.caption)
                    .foregroundColor(.ncSecondary)
            } else {
                ForEach(coordinator.discoveredPeers) { peer in
                    Button(action: { coordinator.invitePeer(peer) }) {
                        HStack {
                            Image(systemName: "iphone")
                                .foregroundColor(.accentColor)
                            Text(peer.displayName)
                            Spacer()
                            Image(systemName: "arrow.right.circle")
                                .foregroundColor(.accentColor)
                                .font(.subheadline)
                        }
                    }
                }
            }
            Button(role: .cancel, action: { coordinator.stopDiscovery() }) {
                Text("Cancel")
                    .frame(maxWidth: .infinity, alignment: .center)
                    .foregroundColor(.red)
            }

        case .connecting(let peerName):
            SyncProgressRow(status: "Connecting to \(peerName)…", onCancel: coordinator.stopDiscovery)

        case .handshaking(let peerName):
            SyncProgressRow(status: "Handshaking with \(peerName)…", onCancel: coordinator.stopDiscovery)

        case .awaitingApproval(let peerName):
            SyncProgressRow(status: "Awaiting approval from \(peerName)…", onCancel: coordinator.stopDiscovery)

        case .exchangingLogs(let peerName):
            SyncProgressRow(status: "Exchanging activity logs with \(peerName)…", onCancel: coordinator.stopDiscovery)

        case .syncing(let peerName, let count, let current):
            SyncProgressRow(
                status: current > 0
                    ? "Comparing \(current)/\(count) items with \(peerName)…"
                    : "Checking \(count) items with \(peerName)…",
                onCancel: coordinator.stopDiscovery
            )

        case .computing(let peerName, let current, let total):
            SyncProgressRow(
                status: current < total
                    ? "Computing \(current)/\(total) changes with \(peerName)…"
                    : "Sending updates to \(peerName)…",
                onCancel: coordinator.stopDiscovery
            )

        case .done(let peerName, let itemsExchanged):
            Label(
                itemsExchanged == 0
                    ? "Already up to date with \(peerName)"
                    : "Synced \(itemsExchanged) item\(itemsExchanged == 1 ? "" : "s") with \(peerName)",
                systemImage: "checkmark.circle.fill"
            )
            .foregroundColor(.green)
            Button(action: { coordinator.stopDiscovery() }) {
                Text("Done")
                    .frame(maxWidth: .infinity, alignment: .center)
            }

        case .failed(let error):
            Label(errorMessage(for: error), systemImage: "exclamationmark.triangle.fill")
                .foregroundColor(.red)
            Button(action: { coordinator.stopDiscovery() }) {
                Text("Dismiss")
                    .frame(maxWidth: .infinity, alignment: .center)
            }
        }
    }

    private func errorMessage(for error: SyncError) -> String {
        switch error {
        case .noPeersFound: return "No nearby devices found. Make sure both devices have the screen open."
        case .declined: return "Connection was declined by the other device."
        case .interrupted: return "Connection was interrupted."
        case .noSharedStorages: return "No shared storage directories between these devices."
        case .unknown: return "An unexpected error occurred."
        }
    }
}

// MARK: - Progress Row

private struct SyncProgressRow: View {
    let status: String
    let onCancel: () -> Void

    var body: some View {
        HStack {
            ProgressView()
                .scaleEffect(0.8)
            Text(status)
                .foregroundColor(.ncSecondary)
                .font(.subheadline)
            Spacer()
        }
        Button(role: .cancel, action: onCancel) {
            Text("Cancel")
                .frame(maxWidth: .infinity, alignment: .center)
                .foregroundColor(.red)
        }
    }
}

// MARK: - Trusted Peer Row

private struct TrustedPeerRow: View {
    let peer: TrustedPeer

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(peer.deviceName)
                .font(.body)
            Text("Approved \(approvedDate)")
                .font(.caption)
                .foregroundColor(.ncSecondary)
            if !peer.sharedSdKeys.isEmpty {
                Text("\(peer.sharedSdKeys.count) shared storage\(peer.sharedSdKeys.count == 1 ? "" : "s")")
                    .font(.caption2)
                    .foregroundColor(.ncSecondary)
            }
        }
    }

    private var approvedDate: String {
        let date = Date(timeIntervalSince1970: Double(peer.approvedAt) / 1000)
        return date.formatted(date: .abbreviated, time: .omitted)
    }
}
