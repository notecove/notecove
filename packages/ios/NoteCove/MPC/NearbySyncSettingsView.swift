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
                Button(action: startSync) {
                    Label("Start Nearby Sync", systemImage: "antenna.radiowaves.left.and.right")
                }
                .disabled(coordinator.isSyncing)

                if coordinator.isSyncing {
                    HStack {
                        ProgressView()
                            .scaleEffect(0.8)
                        Text("Scanning for nearby devices...")
                            .foregroundColor(.secondary)
                            .font(.subheadline)
                    }
                }
            } header: {
                Text("Nearby Sync")
            } footer: {
                Text("Syncs notes and tasks directly with nearby devices over Wi-Fi or Bluetooth without iCloud.")
                    .font(.caption)
            }

            Section("Trusted Devices") {
                if coordinator.trustedPeers.isEmpty {
                    Text("No trusted devices yet.")
                        .foregroundColor(.secondary)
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

    private func startSync() {
        coordinator.startSync()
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
                .foregroundColor(.secondary)
            if !peer.sharedSdKeys.isEmpty {
                Text("\(peer.sharedSdKeys.count) shared storage\(peer.sharedSdKeys.count == 1 ? "" : "s")")
                    .font(.caption2)
                    .foregroundColor(.secondary)
            }
        }
    }

    private var approvedDate: String {
        let date = Date(timeIntervalSince1970: Double(peer.approvedAt) / 1000)
        return date.formatted(date: .abbreviated, time: .omitted)
    }
}
