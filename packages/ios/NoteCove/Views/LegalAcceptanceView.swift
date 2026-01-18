import SwiftUI

/**
 * Legal Acceptance View
 *
 * Shown during onboarding to ensure users accept the current legal terms version.
 * On decline, keeps showing the view (blocking) until user accepts or manually closes app.
 */
struct LegalAcceptanceView: View {
    let onAccept: () -> Void
    let onDecline: () -> Void

    @State private var showingDeclineAlert = false
    private let legalURLs = LegalURLs.current()

    var body: some View {
        VStack(spacing: 0) {
            // Scrollable content area
            ScrollView {
                VStack(spacing: 24) {
                    Spacer()
                        .frame(height: 32)

                    // Header
                    VStack(spacing: 16) {
                        Image(systemName: "doc.text")
                            .font(.system(size: 60))
                            .foregroundStyle(.blue)

                        Text("Terms and Privacy Notice")
                            .font(.title)
                            .fontWeight(.bold)
                            .multilineTextAlignment(.center)
                    }

                    // Summary text
                    VStack(alignment: .leading, spacing: 16) {
                        Text("By continuing to use this app, you agree to the Terms of Service and acknowledge the Privacy Policy.")
                            .font(.body)
                            .foregroundStyle(.primary)

                        VStack(alignment: .leading, spacing: 12) {
                            bulletPoint("Your notes and tasks are stored locally or in cloud storage you control.")
                            bulletPoint("The app does not access or collect your content.")
                            bulletPoint("Optional usage and diagnostic metrics are disabled by default and can be enabled in Settings.")
                        }
                    }
                    .padding()
                    .background(
                        RoundedRectangle(cornerRadius: 12)
                            .fill(Color(.secondarySystemBackground))
                    )

                    // Links to full documents
                    VStack(alignment: .leading, spacing: 16) {
                        Text("Review the complete legal documents:")
                            .font(.callout)
                            .foregroundStyle(.secondary)

                        HStack(spacing: 12) {
                            legalLinkButton("Terms of Service", url: legalURLs.termsOfService)
                            legalLinkButton("Privacy Policy", url: legalURLs.privacyPolicy)
                        }
                    }

                    Spacer()
                        .frame(height: 32)
                }
                .padding(.horizontal, 40)
            }

            // Action buttons (fixed at bottom)
            VStack(spacing: 12) {
                Button(action: {
                    logLegal("User accepted legal terms")
                    onAccept()
                }) {
                    Text("Accept")
                        .font(.headline)
                        .frame(maxWidth: .infinity)
                        .padding()
                }
                .glassButton(prominent: true)

                Button(action: {
                    logLegal("User tapped decline button")
                    showingDeclineAlert = true
                }) {
                    Text("Decline")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity)
                        .padding()
                }
            }
            .padding(.horizontal, 40)
            .padding(.bottom, 32)
        }
        .alert("Cannot Continue", isPresented: $showingDeclineAlert) {
            Button("OK", role: .cancel) {
                logLegal("User acknowledged decline alert")
            }
        } message: {
            Text("You must accept the Terms of Service and Privacy Policy to use NoteCove. You can close the app manually if you do not wish to accept.")
        }
    }

    private func bulletPoint(_ text: String) -> some View {
        HStack(alignment: .top, spacing: 8) {
            Text("•")
                .font(.body)
                .foregroundStyle(.primary)
            Text(text)
                .font(.body)
                .foregroundStyle(.primary)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func legalLinkButton(_ title: String, url: URL) -> some View {
        Link(destination: url) {
            Text(title)
                .font(.callout)
                .foregroundStyle(.blue)
                .padding(.horizontal, 16)
                .padding(.vertical, 10)
                .background(
                    RoundedRectangle(cornerRadius: 8)
                        .fill(Color(.tertiarySystemBackground))
                )
        }
        .simultaneousGesture(TapGesture().onEnded {
            logLegal("User opened legal document", ["document": title])
        })
    }
}

#Preview {
    LegalAcceptanceView(
        onAccept: {
            print("Accepted")
        },
        onDecline: {
            print("Declined")
        }
    )
}
