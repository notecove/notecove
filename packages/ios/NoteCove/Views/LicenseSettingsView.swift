/**
 * LicenseSettingsView
 *
 * Settings section for activating and deactivating a NoteCove license.
 * Shows a text field for pasting a license JWT when inactive, or license
 * details (email, features, expiry) with a deactivate button when active.
 */

import SwiftUI

struct LicenseSettingsView: View {
    @ObservedObject var entitlementService: EntitlementService
    @State private var licenseKey: String = ""
    @State private var isActivating = false
    @State private var isDeactivating = false
    @State private var errorMessage: String?
    @State private var showDeactivateConfirm = false

    var body: some View {
        let status = entitlementService.status

        if status.active {
            activeView(status: status)
        } else {
            inactiveView
        }
    }

    // MARK: - Active state

    @ViewBuilder
    private func activeView(status: LicenseStatus) -> some View {
        Section {
            HStack {
                Image(systemName: "checkmark.seal.fill")
                    .foregroundStyle(.green)
                Text("Licensed")
                    .fontWeight(.medium)
            }

            if let email = status.email {
                LabeledContent("Email", value: email)
            }

            if !status.features.isEmpty {
                LabeledContent("Features", value: status.features.joined(separator: ", "))
            }

            if let licenseType = status.licenseType {
                LabeledContent("Type", value: licenseType == "one_time" ? "Perpetual" : "Subscription")
            }

            if let expiresAt = status.expiresAt {
                LabeledContent("Expires", value: expiresAt.formatted(date: .abbreviated, time: .omitted))
            } else {
                LabeledContent("Expires", value: "Never")
            }

            Button(role: .destructive) {
                showDeactivateConfirm = true
            } label: {
                if isDeactivating {
                    ProgressView()
                        .frame(maxWidth: .infinity, alignment: .center)
                } else {
                    Text("Deactivate License")
                        .frame(maxWidth: .infinity, alignment: .center)
                }
            }
            .disabled(isDeactivating)
            .confirmationDialog(
                "Deactivate License",
                isPresented: $showDeactivateConfirm,
                titleVisibility: .visible
            ) {
                Button("Deactivate", role: .destructive) {
                    Task { await deactivate() }
                }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("Your license will be removed from this device. You can reactivate it later.")
            }
        } header: {
            Text("License")
        }
    }

    // MARK: - Inactive state

    private var inactiveView: some View {
        Section {
            VStack(alignment: .leading, spacing: 8) {
                Text("Enter your license key to unlock premium features.")
                    .font(.footnote)
                    .foregroundStyle(.ncSecondary)

                TextField("Paste license key…", text: $licenseKey, axis: .vertical)
                    .lineLimit(3...6)
                    .font(.system(.footnote, design: .monospaced))
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.never)
                    .accessibilityLabel("License Key")
            }

            if let error = errorMessage {
                Text(error)
                    .font(.footnote)
                    .foregroundStyle(.red)
            }

            Button {
                Task { await activate() }
            } label: {
                if isActivating {
                    ProgressView()
                        .frame(maxWidth: .infinity, alignment: .center)
                } else {
                    Text("Activate")
                        .frame(maxWidth: .infinity, alignment: .center)
                }
            }
            .disabled(licenseKey.trimmingCharacters(in: .whitespaces).isEmpty || isActivating)
        } header: {
            Text("License")
        }
    }

    // MARK: - Actions

    private func activate() async {
        let key = licenseKey.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !key.isEmpty else { return }

        isActivating = true
        errorMessage = nil
        defer { isActivating = false }

        do {
            try await entitlementService.activate(jwt: key)
            licenseKey = ""
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func deactivate() async {
        isDeactivating = true
        defer { isDeactivating = false }
        await entitlementService.deactivate()
    }
}
