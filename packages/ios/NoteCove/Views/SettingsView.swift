import SwiftUI

// MARK: - Liquid Glass View Modifier

/// A view modifier that applies glass button styling on iOS 26+
struct GlassButtonModifier: ViewModifier {
    let isProminent: Bool

    func body(content: Content) -> some View {
        if #available(iOS 26.0, *) {
            if isProminent {
                content.buttonStyle(.glassProminent)
            } else {
                content.buttonStyle(.glass)
            }
        } else {
            if isProminent {
                content.buttonStyle(.borderedProminent)
            } else {
                content.buttonStyle(.bordered)
            }
        }
    }
}

extension View {
    /// Apply glass button style on iOS 26+, bordered on earlier versions
    func glassButton(prominent: Bool = false) -> some View {
        modifier(GlassButtonModifier(isProminent: prominent))
    }
}

// MARK: - Paranoid Mode Helper

/// Global helper to check if paranoid mode is enabled
enum ParanoidMode {
    /// Check if paranoid mode is enabled
    static var isEnabled: Bool {
        UserDefaults.standard.bool(forKey: "paranoidMode")
    }
}

/// User-configurable appearance theme
enum AppTheme: String, CaseIterable, Identifiable {
    case system = "System"
    case light = "Light"
    case dark = "Dark"

    var id: String { rawValue }

    var colorScheme: ColorScheme? {
        switch self {
        case .system: return nil
        case .light: return .light
        case .dark: return .dark
        }
    }

    var icon: String {
        switch self {
        case .system: return "circle.lefthalf.filled"
        case .light: return "sun.max.fill"
        case .dark: return "moon.fill"
        }
    }
}

/// Settings view for app configuration
struct SettingsView: View {
    @AppStorage("appTheme") private var appTheme: AppTheme = .system
    @AppStorage("paranoidMode") private var paranoidMode: Bool = false
    @Environment(\.dismiss) private var dismiss
    @EnvironmentObject var appState: AppState
    @ObservedObject private var storageManager = StorageDirectoryManager.shared
    @State private var showingAddStorage = false

    var body: some View {
        NavigationStack {
            Form {
                // Appearance section
                Section {
                    Picker("Theme", selection: $appTheme) {
                        ForEach(AppTheme.allCases) { theme in
                            Label(theme.rawValue, systemImage: theme.icon)
                                .tag(theme)
                        }
                    }
                } header: {
                    Text("Appearance")
                } footer: {
                    Text("Choose how NoteCove appears. System follows your device settings.")
                }

                // Privacy section
                Section {
                    Toggle(isOn: $paranoidMode) {
                        Label("Paranoid Mode", systemImage: "lock.shield")
                    }
                } header: {
                    Text("Privacy")
                } footer: {
                    Text("When enabled, disables all network features including link previews and external content loading. Your notes stay completely offline.")
                }

                // Storage section - show all registered SDs
                Section {
                    ForEach(storageManager.registeredDirectories) { dir in
                        HStack {
                            VStack(alignment: .leading, spacing: 4) {
                                HStack {
                                    Text(dir.name)
                                        .fontWeight(dir.id == storageManager.activeDirectory?.id ? .semibold : .regular)
                                    if dir.id == storageManager.activeDirectory?.id {
                                        Text("Active")
                                            .font(.caption)
                                            .foregroundStyle(.white)
                                            .padding(.horizontal, 6)
                                            .padding(.vertical, 2)
                                            .background(Color.accentColor)
                                            .clipShape(Capsule())
                                    }
                                }
                                Text(dir.type.capitalized)
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }

                            Spacer()

                            if dir.id != storageManager.activeDirectory?.id {
                                Button("Set Active") {
                                    storageManager.setFocusedDirectory(id: dir.id)
                                }
                                .buttonStyle(.bordered)
                                .controlSize(.small)
                            }
                        }
                    }

                    Button {
                        showingAddStorage = true
                    } label: {
                        Label("Add Storage Location", systemImage: "plus.circle")
                    }

                    Button(role: .destructive) {
                        appState.resetOnboarding()
                        dismiss()
                    } label: {
                        Label("Reset All Storage", systemImage: "trash")
                    }
                } header: {
                    Text("Storage Locations")
                } footer: {
                    Text("You can sync notes across multiple storage locations. The active location is used for new notes.")
                }

                // About section
                Section {
                    LabeledContent("Version") {
                        Text(Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "1.0")
                            .foregroundStyle(.secondary)
                    }

                    LabeledContent("Build") {
                        Text(Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "1")
                            .foregroundStyle(.secondary)
                    }

                    LabeledContent("Profile ID") {
                        Text(ProfileID.shared.id)
                            .foregroundStyle(.secondary)
                            .font(.system(.caption, design: .monospaced))
                            .textSelection(.enabled)
                    }

                    LabeledContent("Instance ID") {
                        Text(appState.instanceId)
                            .foregroundStyle(.secondary)
                            .font(.system(.caption, design: .monospaced))
                            .textSelection(.enabled)
                    }
                } header: {
                    Text("About")
                } footer: {
                    Text("Profile ID identifies your user account. Instance ID identifies this device installation.")
                }
            }
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") {
                        dismiss()
                    }
                }
            }
            .sheet(isPresented: $showingAddStorage) {
                AddStorageView()
            }
        }
    }
}

// Make AppTheme work with @AppStorage
extension AppTheme: RawRepresentable {
    init?(rawValue: String) {
        switch rawValue {
        case "System": self = .system
        case "Light": self = .light
        case "Dark": self = .dark
        default: self = .system
        }
    }
}

#Preview {
    SettingsView()
        .environmentObject(AppState())
}
