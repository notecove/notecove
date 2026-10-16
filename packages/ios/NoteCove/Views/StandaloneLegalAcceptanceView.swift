import SwiftUI

/// Standalone legal acceptance view shown when legal terms change
///
/// This view is shown independently of onboarding when the legal terms
/// version changes. Users who have already completed onboarding will see
/// only this screen, then return to the main app after accepting.
struct StandaloneLegalAcceptanceView: View {
    @EnvironmentObject var appState: AppState
    @State private var showingDeclineAlert = false

    var body: some View {
        LegalAcceptanceContentView(
            onAccept: {
                appState.completeLegalAcceptance()
            },
            onDecline: {
                showingDeclineAlert = true
            }
        )
        .alert("Terms Required", isPresented: $showingDeclineAlert) {
            Button("OK", role: .cancel) {}
        } message: {
            Text("You must accept the Terms of Service and Privacy Policy to use NoteCove.")
        }
    }
}

/// Reusable legal acceptance content view
///
/// This view can be used in both standalone mode and as part of onboarding
struct LegalAcceptanceContentView: View {
    let onAccept: () -> Void
    let onDecline: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            // Header
            VStack(spacing: 8) {
                Text("Terms and Privacy Notice")
                    .font(.largeTitle)
                    .fontWeight(.bold)
                    .padding(.top, 40)
            }
            .padding(.horizontal)

            // Content
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    Text("By continuing to use this app, you agree to the Terms of Service and acknowledge the Privacy Policy.")
                        .font(.body)

                    VStack(alignment: .leading, spacing: 12) {
                        bulletPoint("Your notes and tasks are stored locally or in cloud storage you control.")
                        bulletPoint("The app does not access or collect your content.")
                        bulletPoint("Optional usage and diagnostic metrics are disabled by default and can be enabled in Settings.")
                    }

                    VStack(alignment: .leading, spacing: 12) {
                        Text("Review the complete legal documents:")
                            .font(.subheadline)
                            .foregroundStyle(.ncSecondary)

                        let urls = LegalURLs.current()

                        HStack(spacing: 12) {
                            Link(destination: urls.termsOfService) {
                                Label("Terms of Service", systemImage: "doc.text")
                                    .frame(maxWidth: .infinity)
                                    .padding()
                                    .background(Color(.systemGray6))
                                    .cornerRadius(8)
                            }
                            .accessibilityLabel("Terms of Service")
                            .accessibilityHint("Opens the Terms of Service in your browser")

                            Link(destination: urls.privacyPolicy) {
                                Label("Privacy Policy", systemImage: "hand.raised")
                                    .frame(maxWidth: .infinity)
                                    .padding()
                                    .background(Color(.systemGray6))
                                    .cornerRadius(8)
                            }
                            .accessibilityLabel("Privacy Policy")
                            .accessibilityHint("Opens the Privacy Policy in your browser")
                        }
                    }
                }
                .padding()
            }

            // Buttons
            VStack(spacing: 12) {
                Button(action: onAccept) {
                    Text("Accept")
                        .frame(maxWidth: .infinity)
                        .padding()
                        .background(Color.accentColor)
                        .foregroundColor(.white)
                        .cornerRadius(10)
                }
                .glassButton(prominent: true)
                .accessibilityLabel("Accept")
                .accessibilityHint("Accepts the Terms of Service and Privacy Policy")

                Button(action: onDecline) {
                    Text("Decline")
                        .frame(maxWidth: .infinity)
                        .padding()
                        .foregroundColor(.ncSecondary)
                }
                .accessibilityLabel("Decline")
                .accessibilityHint("Declines the Terms of Service")
            }
            .padding()
        }
    }

    private func bulletPoint(_ text: String) -> some View {
        HStack(alignment: .top, spacing: 8) {
            Text("•")
                .font(.body)
            Text(text)
                .font(.body)
        }
    }
}

#Preview {
    StandaloneLegalAcceptanceView()
        .environmentObject(AppState())
}
