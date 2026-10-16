import SwiftUI

/// Sheet presented when an incoming peer connection needs approval.
/// Auto-declines after 30 seconds.
struct PeerApprovalView: View {
    let peerInfo: PeerInfo
    let onDecision: (Bool) -> Void

    @State private var secondsRemaining = 30
    @State private var timer: Timer?

    var body: some View {
        NavigationView {
            VStack(spacing: 24) {
                Image(systemName: "laptopcomputer.and.iphone")
                    .font(.system(size: 56))
                    .foregroundColor(.accentColor)

                VStack(spacing: 8) {
                    Text("Nearby Sync Request")
                        .font(.title2).fontWeight(.semibold)
                    Text("\(peerInfo.hostname) wants to sync notes and tasks with this device.")
                        .multilineTextAlignment(.center)
                        .foregroundColor(.ncSecondary)
                    Text("NoteCove \(peerInfo.appVersion)")
                        .font(.caption)
                        .foregroundColor(.ncSecondary)
                }

                if !peerInfo.sharedSdKeys.isEmpty {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Shared storage (\(peerInfo.sharedSdKeys.count)):")
                            .font(.subheadline).foregroundColor(.ncSecondary)
                        ForEach(peerInfo.sharedSdKeys, id: \.self) { key in
                            Label(key, systemImage: "folder")
                                .font(.subheadline)
                        }
                    }
                    .padding()
                    .background(Color(.secondarySystemBackground))
                    .cornerRadius(12)
                }

                Text("Auto-declining in \(secondsRemaining)s")
                    .font(.caption)
                    .foregroundColor(.ncSecondary)

                HStack(spacing: 16) {
                    Button(action: { decide(false) }) {
                        Text("Decline")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.bordered)
                    .tint(.red)

                    Button(action: { decide(true) }) {
                        Text("Approve")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                }
            }
            .padding()
            .navigationBarHidden(true)
        }
        .onAppear { startCountdown() }
        .onDisappear { timer?.invalidate() }
    }

    private func startCountdown() {
        timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { _ in
            if secondsRemaining > 1 {
                secondsRemaining -= 1
            } else {
                decide(false)
            }
        }
    }

    private func decide(_ approved: Bool) {
        timer?.invalidate()
        timer = nil
        onDecision(approved)
    }
}
