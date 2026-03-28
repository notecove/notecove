//
//  MentionPopoverView.swift
//  NoteCove
//
//  Popover view for displaying mention details and actions.
//

import SwiftUI

struct MentionPopoverView: View {
    @Environment(\.dismiss) var dismiss
    @Environment(\.colorSchemeContrast) private var contrast

    let profileId: String
    let handle: String
    let displayName: String
    let onSearchMentions: () -> Void

    var body: some View {
        NavigationView {
            VStack(spacing: 24) {
                // Avatar
                ZStack {
                    Circle()
                        .fill(profileColor)
                        .frame(width: 80, height: 80)

                    Text(initial)
                        .font(.system(size: 32, weight: .semibold))
                        .foregroundColor(.white)
                }
                .padding(.top, 24)
                .accessibilityLabel("\(displayName) avatar")
                .accessibilityHidden(true)

                // Display name
                Text(displayName)
                    .font(.title2)
                    .fontWeight(.semibold)

                // Handle
                Text("@\(handle)")
                    .font(.body)
                    .foregroundColor(contrast == .increased ? .primary : .secondary)

                Spacer()

                // Search button
                Button {
                    onSearchMentions()
                    dismiss()
                } label: {
                    Label("Find notes mentioning this person", systemImage: "magnifyingglass")
                        .frame(maxWidth: .infinity)
                        .padding()
                        .background(Color.accentColor)
                        .foregroundColor(.white)
                        .cornerRadius(12)
                }
                .padding(.horizontal)
                .padding(.bottom, 24)
                .accessibilityLabel("Find notes mentioning \(displayName)")
                .accessibilityHint("Double tap to search for notes that mention @\(handle)")
            }
            .navigationTitle("Mention")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") {
                        dismiss()
                    }
                    .accessibilityLabel("Close mention details")
                }
            }
        }
    }

    /// Generate initial from display name
    private var initial: String {
        displayName.first.map(String.init)?.uppercased() ?? "?"
    }

    /// Generate consistent color from profileId hash
    private var profileColor: Color {
        let hash = abs(profileId.hashValue)
        let hue = Double(hash % 360) / 360.0
        return Color(hue: hue, saturation: 0.7, brightness: 0.5)
    }
}

#Preview {
    MentionPopoverView(
        profileId: "test-profile-123",
        handle: "alice",
        displayName: "Alice Smith"
    ) {
        print("Search mentions for @alice")
    }
}
