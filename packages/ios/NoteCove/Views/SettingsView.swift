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

// Note: ParanoidMode is defined in Utilities/ParanoidMode.swift

/// Link display mode preference for web links
enum LinkDisplayMode: String, CaseIterable, Identifiable {
    case unfurl = "Unfurl"
    case chip = "Chip"
    case link = "Plain Link"

    var id: String { rawValue }

    var description: String {
        switch self {
        case .unfurl: return "Show rich previews for single links in paragraphs, chips for multiple links"
        case .chip: return "Show all links as compact chips with favicon and title"
        case .link: return "Show links as plain text without decoration"
        }
    }

    var icon: String {
        switch self {
        case .unfurl: return "rectangle.expand.vertical"
        case .chip: return "link.badge.plus"
        case .link: return "link"
        }
    }

    /// Convert to the preference value used by the editor
    var editorPreference: String {
        switch self {
        case .unfurl: return "unfurl"
        case .chip: return "chip"
        case .link: return "link"
        }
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
    @AppStorage("linkDisplayMode") private var linkDisplayMode: LinkDisplayMode = .unfurl
    @Environment(\.dismiss) private var dismiss
    @EnvironmentObject var appState: AppState
    @ObservedObject private var storageManager = StorageDirectoryManager.shared
    @State private var showingAddStorage = false
    @State private var showingRenameAlert = false
    @State private var renameSDName = ""
    @State private var sdToRename: StorageDirectoryInfo?
    @State private var showingRemoveConfirmation = false
    @State private var sdToRemove: StorageDirectoryInfo?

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

                // Link Display section
                Section {
                    Picker(selection: $linkDisplayMode) {
                        ForEach(LinkDisplayMode.allCases) { mode in
                            Label(mode.rawValue, systemImage: mode.icon)
                                .tag(mode)
                        }
                    } label: {
                        Label("Link Display", systemImage: "link")
                    }
                } header: {
                    Text("Links")
                } footer: {
                    Text(linkDisplayMode.description)
                }

                // Storage section - show all registered SDs
                Section {
                    ForEach(storageManager.registeredDirectories) { dir in
                        HStack {
                            Image(systemName: dir.type == "icloud" ? "icloud" : "externaldrive")
                                .foregroundStyle(.secondary)
                                .frame(width: 24)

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
                                Text(dir.type == "icloud" ? "iCloud" : "Local")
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
                        .contextMenu {
                            Button {
                                sdToRename = dir
                                renameSDName = dir.name
                                showingRenameAlert = true
                            } label: {
                                Label("Rename", systemImage: "pencil")
                            }

                            if dir.id != storageManager.activeDirectory?.id {
                                Button {
                                    storageManager.setFocusedDirectory(id: dir.id)
                                } label: {
                                    Label("Set as Active", systemImage: "checkmark.circle")
                                }
                            }

                            Divider()

                            Button(role: .destructive) {
                                sdToRemove = dir
                                showingRemoveConfirmation = true
                            } label: {
                                Label("Remove", systemImage: "xmark.circle")
                            }
                            .disabled(storageManager.registeredDirectories.count <= 1)
                        }
                        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                            if storageManager.registeredDirectories.count > 1 {
                                Button(role: .destructive) {
                                    sdToRemove = dir
                                    showingRemoveConfirmation = true
                                } label: {
                                    Label("Remove", systemImage: "xmark.circle")
                                }
                            }

                            Button {
                                sdToRename = dir
                                renameSDName = dir.name
                                showingRenameAlert = true
                            } label: {
                                Label("Rename", systemImage: "pencil")
                            }
                            .tint(.blue)
                        }
                    }

                    Button {
                        showingAddStorage = true
                    } label: {
                        Label("Add Storage Location", systemImage: "plus.circle")
                    }
                } header: {
                    Text("Storage Locations")
                } footer: {
                    Text("Swipe left on a storage location to rename or remove it. The active location is used for new notes.")
                }

                #if DEBUG
                // Debug utilities (DEBUG builds only)
                Section {
                    NavigationLink {
                        DebugUtilitiesView()
                    } label: {
                        Label("Debug Utilities", systemImage: "hammer.fill")
                    }
                } header: {
                    Text("Developer")
                } footer: {
                    Text("Debug utilities for testing shared utilities and inspecting app state. Only available in DEBUG builds.")
                }
                #endif

                // Legal section
                Section {
                    let urls = LegalURLs.current()

                    Link(destination: urls.termsOfService) {
                        Label("Terms of Service", systemImage: "doc.text")
                    }

                    Link(destination: urls.privacyPolicy) {
                        Label("Privacy Policy", systemImage: "hand.raised")
                    }
                } header: {
                    Text("Legal")
                } footer: {
                    Text("Review the Terms of Service and Privacy Policy.")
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
            .alert("Rename Storage", isPresented: $showingRenameAlert) {
                TextField("Name", text: $renameSDName)
                Button("Cancel", role: .cancel) { }
                Button("Rename") {
                    if let sd = sdToRename, !renameSDName.isEmpty {
                        storageManager.renameDirectory(id: sd.id, newName: renameSDName)
                    }
                }
            } message: {
                Text("Enter a new name for this storage location.")
            }
            .alert("Remove Storage?", isPresented: $showingRemoveConfirmation) {
                Button("Cancel", role: .cancel) { }
                Button("Remove", role: .destructive) {
                    if let sd = sdToRemove {
                        storageManager.unregisterDirectory(id: sd.id)
                    }
                }
            } message: {
                Text("This will remove the storage location from NoteCove. Your notes will not be deleted and you can add this location again later.")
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

// Make LinkDisplayMode work with @AppStorage
extension LinkDisplayMode: RawRepresentable {
    init?(rawValue: String) {
        switch rawValue {
        case "Unfurl": self = .unfurl
        case "Chip": self = .chip
        case "Plain Link": self = .link
        default: self = .unfurl
        }
    }
}

#Preview {
    SettingsView()
        .environmentObject(AppState())
}
