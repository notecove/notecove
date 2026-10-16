import SwiftUI

/// Shown when a note's iCloud files are still downloading.
/// Appears after ~1 second of waiting, replacing the generic loading spinner.
struct CloudDownloadProgressView: View {
    let pendingCount: Int

    var body: some View {
        VStack(spacing: 16) {
            Image(systemName: "icloud.and.arrow.down")
                .font(.largeTitle)
                .foregroundStyle(.blue)
                .accessibilityHidden(true)

            Text("Downloading from iCloud...")
                .font(.headline)

            Text("\(pendingCount) file\(pendingCount == 1 ? "" : "s") remaining")
                .font(.subheadline)
                .foregroundStyle(.ncSecondary)
                .monospacedDigit()

            ProgressView()
                .padding(.top, 4)
                .accessibilityLabel("Downloading from iCloud")
                .accessibilityValue("\(pendingCount) files remaining")
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Downloading from iCloud, \(pendingCount) file\(pendingCount == 1 ? "" : "s") remaining")
    }
}

#Preview("5 files") {
    CloudDownloadProgressView(pendingCount: 5)
}

#Preview("1 file") {
    CloudDownloadProgressView(pendingCount: 1)
}
