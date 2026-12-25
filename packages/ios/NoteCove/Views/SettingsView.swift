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

extension SettingsView {
    /// Per-storage controls for an encrypted SD: unlock or lock, Face ID gate, change passphrase
    @ViewBuilder
    func encryptedControls(for dir: StorageDirectoryInfo) -> some View {
        if lockObserver.isLocked(dir) {
            Button("Unlock…") { sdToUnlock = dir }
                .font(.caption)
                .frame(minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
                .accessibilityIdentifier("settings-unlock-sd")
        } else {
            if SDUnlockManager.shared.mode(forSD: dir.id) == .passwordless, deviceHasBiometry() {
                Toggle("Require Face ID to open", isOn: Binding(
                    get: { SDUnlockManager.shared.requiresBiometrics(sdId: dir.id) },
                    set: { SDUnlockManager.shared.setRequireBiometrics($0, sdId: dir.id) }
                ))
                .font(.caption)
            }
            if !dir.encryption.isFrozen {
                Button("Change Passphrase…") { sdToChangePassphrase = dir }
                    .font(.caption)
                    .frame(minHeight: 44, alignment: .leading)
                    .contentShape(Rectangle())
                    .accessibilityIdentifier("settings-change-passphrase")
            }
            Button("Lock Now") {
                if let url = dir.url { SDKeyRegistry.shared.lock(root: url) }
            }
            .font(.caption)
            .frame(minHeight: 44, alignment: .leading)
            .contentShape(Rectangle())
            .accessibilityIdentifier("settings-lock-now")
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

/// Body font family preference for the editor
enum BodyFontFamily: String, CaseIterable, Identifiable {
    // Sans-serif
    case system = "System Default"
    case helvetica = "Helvetica"
    case verdana = "Verdana"
    // Serif
    case georgia = "Georgia"
    case times = "Times New Roman"
    case palatino = "Palatino"
    // Monospace
    case monospace = "Monospace"

    var id: String { rawValue }

    var icon: String {
        switch self {
        case .system, .helvetica, .verdana:
            return "textformat"
        case .georgia, .times, .palatino:
            return "text.book.closed"
        case .monospace:
            return "terminal"
        }
    }

    /// CSS font-family value for the editor
    var cssValue: String {
        switch self {
        case .system:
            return "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
        case .helvetica:
            return "Helvetica Neue, Helvetica, Arial, sans-serif"
        case .verdana:
            return "Verdana, Geneva, sans-serif"
        case .georgia:
            return "Georgia, 'Times New Roman', Times, serif"
        case .times:
            return "'Times New Roman', Times, Georgia, serif"
        case .palatino:
            return "'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif"
        case .monospace:
            return "'SF Mono', Menlo, Monaco, Consolas, 'Liberation Mono', monospace"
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
    @AppStorage("bodyFontFamily") private var bodyFontFamily: BodyFontFamily = .system
    @AppStorage("paranoidMode") private var paranoidMode: Bool = false
    @AppStorage("linkDisplayMode") private var linkDisplayMode: LinkDisplayMode = .unfurl
    @AppStorage("showWordCount") private var showWordCount: Bool = false
    @AppStorage("wordCountIncludeSubfolders") private var wordCountIncludeSubfolders: Bool = false
    @AppStorage("spellcheckEnabled") private var spellcheckEnabled: Bool = true
    @AppStorage(CommentReplyDiscardPreference.key) private var warnOnDiscardingUnsavedCommentReply: Bool = true
    @AppStorage(SpotlightEncryptedSDIndexingPreference.key) private var indexEncryptedSDsInSpotlight: Bool = false
    @State private var semanticSearchEnabled: Bool = true
    @Environment(\.dismiss) private var dismiss
    @EnvironmentObject var appState: AppState
    @ObservedObject private var storageManager = StorageDirectoryManager.shared
    @State private var showingAddStorage = false
    @ObservedObject private var lockObserver = SDLockObserver.shared
    @State private var sdToChangePassphrase: StorageDirectoryInfo?
    @State private var sdToUnlock: StorageDirectoryInfo?
    @AppStorage(SDLockPolicy.delayDefaultsKey) private var encryptedSDLockDelay: Double = SDLockPolicy.defaultDelay
    @State private var showingRenameAlert = false
    @State private var renameSDName = ""
    @State private var sdToRename: StorageDirectoryInfo?
    @State private var showingRemoveConfirmation = false
    @State private var sdToRemove: StorageDirectoryInfo?

    // Keep downloaded
    @ObservedObject private var downloadService = KeepDownloadedService.shared

    // Re-sync
    @ObservedObject private var syncService = BackgroundSyncService.shared
    @State private var showingResyncConfirmation = false
    @State private var showingResyncProgress = false

    // Sync diagnostic
    @State private var showingDiagnosticResult = false
    @State private var diagnosticResultMessage = ""
    @State private var diagnosticResultIsError = false

    // User settings
    @State private var username: String = ""
    @State private var userHandle: String = ""
    @State private var userHandleError: String? = nil
    @State private var isLoadingUserSettings = true

    var body: some View {
        NavigationStack {
            Form {
                // User Settings section
                Section {
                    if isLoadingUserSettings {
                        ProgressView()
                            .frame(maxWidth: .infinity, alignment: .center)
                    } else {
                        TextField("Your Name", text: $username)
                            .textContentType(.name)
                            .autocapitalization(.words)
                            .onChange(of: username) { _, _ in
                                saveUserSettings()
                            }

                        HStack {
                            Text("@")
                                .foregroundStyle(.ncSecondary)
                            TextField("yourhandle", text: $userHandle)
                                .textContentType(.username)
                                .autocapitalization(.none)
                                .autocorrectionDisabled()
                                .onChange(of: userHandle) { _, newValue in
                                    userHandleError = validateUserHandle(newValue)
                                    if userHandleError == nil {
                                        saveUserSettings()
                                    }
                                }
                        }
                        if let error = userHandleError {
                            Text(error)
                                .font(.caption)
                                .foregroundStyle(.red)
                        }
                    }
                } header: {
                    Text("User Settings")
                        .foregroundStyle(.ncSecondary)
                } footer: {
                    if userHandleError == nil {
                        Text("Your name and @handle are used for mentions in notes and collaboration.")
                            .foregroundStyle(.ncSecondary)
                    }
                }

                // Appearance section
                Section {
                    Picker("Theme", selection: $appTheme) {
                        ForEach(AppTheme.allCases) { theme in
                            Label(theme.rawValue, systemImage: theme.icon)
                                .tag(theme)
                        }
                    }

                    Picker("Editor Font", selection: $bodyFontFamily) {
                        ForEach(BodyFontFamily.allCases) { font in
                            Label(font.rawValue, systemImage: font.icon)
                                .tag(font)
                        }
                    }

                    Toggle(isOn: $spellcheckEnabled) {
                        Label("Spellcheck", systemImage: "textformat.abc.dottedunderline")
                    }

                    Toggle(isOn: $showWordCount) {
                        Label("Show Word Count", systemImage: "character.cursor.ibeam")
                    }

                    if showWordCount {
                        Toggle(isOn: $wordCountIncludeSubfolders) {
                            Label("Include Sub-folders", systemImage: "folder")
                        }
                    }
                } header: {
                    Text("Appearance")
                        .foregroundStyle(.ncSecondary)
                } footer: {
                    Text("Choose how NoteCove appears.")
                        .foregroundStyle(.ncSecondary)
                }

                // Privacy section
                Section {
                    Toggle(isOn: $paranoidMode) {
                        Label("Paranoid Mode", systemImage: "lock.shield")
                    }

                    Toggle(isOn: Binding(
                        get: { paranoidMode ? false : indexEncryptedSDsInSpotlight },
                        set: { indexEncryptedSDsInSpotlight = $0 }
                    )) {
                        Label("Index Encrypted SDs in Spotlight", systemImage: "magnifyingglass")
                    }
                    .disabled(paranoidMode)
                } header: {
                    Text("Privacy")
                        .foregroundStyle(.ncSecondary)
                } footer: {
                    Text("When enabled, disables all network features including link previews and external content loading. Your notes stay completely offline.")
                        .foregroundStyle(.ncSecondary)
                    Text("Content from unlocked encrypted Storage Directories is excluded from Spotlight search by default. Enable this to include it while unlocked; it's de-indexed again on lock. Always off in Paranoid Mode.")
                        .foregroundStyle(.ncSecondary)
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
                        .foregroundStyle(.ncSecondary)
                } footer: {
                    Text(linkDisplayMode.description)
                        .foregroundStyle(.ncSecondary)
                }

                // Comments section (applies to comment threads on both notes and tasks)
                Section {
                    Toggle(isOn: $warnOnDiscardingUnsavedCommentReply) {
                        Label("Warn on Unsaved Reply", systemImage: "exclamationmark.bubble")
                    }
                } header: {
                    Text("Comments")
                        .foregroundStyle(.ncSecondary)
                } footer: {
                    Text("Show a confirmation when you close a comment thread while a reply draft hasn't been sent.")
                        .foregroundStyle(.ncSecondary)
                }

                // Storage section - show all registered SDs
                Section {
                    ForEach(storageManager.registeredDirectories) { dir in
                        HStack {
                            Image(systemName: dir.type == "icloud" ? "icloud" : "externaldrive")
                                .foregroundStyle(.ncSecondary)
                                .frame(width: 24)

                            VStack(alignment: .leading, spacing: 4) {
                                HStack {
                                    Text(dir.name)
                                        .fontWeight(dir.id == storageManager.activeDirectory?.id ? .semibold : .regular)
                                    if dir.encryption.kind != .plain {
                                        EncryptedSDMarker(locked: lockObserver.isLocked(dir))
                                    }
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
                                    .foregroundStyle(.ncSecondary)
                                if dir.encryption.kind != .plain {
                                    encryptedControls(for: dir)
                                }
                                if dir.type == "icloud" {
                                    if downloadService.isDownloading {
                                        HStack(spacing: 4) {
                                            ProgressView()
                                                .controlSize(.mini)
                                            Text("Downloading \(downloadService.downloadedFiles)/\(downloadService.totalFiles)")
                                                .font(.caption2)
                                                .foregroundStyle(.ncSecondary)
                                        }
                                    }
                                    Toggle("Keep Downloaded", isOn: Binding(
                                        get: { dir.keepDownloaded },
                                        set: { newValue in
                                            storageManager.setKeepDownloaded(id: dir.id, keepDownloaded: newValue)
                                        }
                                    ))
                                    .font(.caption)
                                    if dir.keepDownloaded {
                                        Button("Refresh Downloads Now") {
                                            Task {
                                                await KeepDownloadedService.shared.forceRefreshAll()
                                            }
                                        }
                                        .font(.caption)
                                        .disabled(downloadService.isDownloading)
                                    }
                                }
                            }

                            Spacer()

                            if dir.id != storageManager.activeDirectory?.id {
                                Button("Set Active") {
                                    storageManager.setFocusedDirectory(id: dir.id)
                                }
                                .buttonStyle(.bordered)
                                .controlSize(.small)
                                .accessibilityLabel("Set \(dir.name) as active storage")
                                .accessibilityHint("Double tap to make this the active storage location for new notes")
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
                                .accessibilityLabel("Remove \(dir.name) storage location")
                            }

                            Button {
                                sdToRename = dir
                                renameSDName = dir.name
                                showingRenameAlert = true
                            } label: {
                                Label("Rename", systemImage: "pencil")
                            }
                            .tint(.blue)
                            .accessibilityLabel("Rename \(dir.name) storage location")
                        }
                    }

                    Button {
                        showingAddStorage = true
                    } label: {
                        Label("Add Storage Location", systemImage: "plus.circle")
                    }

                    if storageManager.registeredDirectories.contains(where: { $0.encryption.kind != .plain }) {
                        Picker("Lock encrypted storage", selection: $encryptedSDLockDelay) {
                            Text("Immediately").tag(0.0)
                            Text("After 1 minute").tag(60.0)
                            Text("After 5 minutes").tag(300.0)
                            Text("After 15 minutes").tag(900.0)
                        }
                        .accessibilityIdentifier("encrypted-lock-delay-picker")
                    }
                } header: {
                    Text("Storage Locations")
                        .foregroundStyle(.ncSecondary)
                } footer: {
                    Text("Swipe left on a storage location to rename or remove it. The active location is used for new notes.")
                        .foregroundStyle(.ncSecondary)
                }

                // Search section
                Section {
                    Toggle(isOn: $semanticSearchEnabled) {
                        Label("Semantic Search", systemImage: "sparkle.magnifyingglass")
                    }
                    .onChange(of: semanticSearchEnabled) { _, newValue in
                        do {
                            try DatabaseManager.shared.setSemanticSearchEnabled(newValue)
                            if newValue {
                                Task.detached(priority: .background) {
                                    try? await EmbeddingIndexer.shared.indexMissingNotes()
                                }
                            }
                        } catch {
                            print("[SettingsView] Failed to save semantic search setting: \(error)")
                        }
                    }
                } header: {
                    Text("Search")
                        .foregroundStyle(.ncSecondary)
                } footer: {
                    Text("When enabled, search can find notes by meaning, not just exact words. Requires AI model inference and indexes notes in the background.")
                        .foregroundStyle(.ncSecondary)
                }

                // Nearby Sync section
                Section {
                    NavigationLink {
                        NearbySyncSettingsView()
                    } label: {
                        Label("Nearby Sync", systemImage: "antenna.radiowaves.left.and.right")
                    }
                } header: {
                    Text("Device Sync")
                        .foregroundStyle(.ncSecondary)
                } footer: {
                    Text("Sync notes and tasks directly with nearby devices over Wi-Fi or Bluetooth.")
                        .foregroundStyle(.ncSecondary)
                }

                // Data section
                Section {
                    Button(role: .destructive) {
                        showingResyncConfirmation = true
                    } label: {
                        Label("Re-sync All Notes", systemImage: "arrow.triangle.2.circlepath")
                    }
                    .accessibilityLabel("Re-sync all notes")
                    .accessibilityHint("Double tap to re-read all notes from storage files")

                    Button {
                        writeSyncDiagnostic()
                    } label: {
                        Label("Write Sync Diagnostic", systemImage: "stethoscope")
                    }
                    .accessibilityLabel("Write sync diagnostic")
                    .accessibilityHint("Double tap to write a diagnostic manifest for each storage location")
                } header: {
                    Text("Data")
                        .foregroundStyle(.ncSecondary)
                } footer: {
                    Text("Re-syncs all notes from storage files. Use this if notes appear out of date or missing. Write Sync Diagnostic captures a snapshot of all entities for troubleshooting sync issues.")
                        .foregroundStyle(.ncSecondary)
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
                        .foregroundStyle(.ncSecondary)
                } footer: {
                    Text("Debug utilities for testing shared utilities and inspecting app state. Only available in DEBUG builds.")
                        .foregroundStyle(.ncSecondary)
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
                        .foregroundStyle(.ncSecondary)
                } footer: {
                    Text("Review the Terms of Service and Privacy Policy.")
                        .foregroundStyle(.ncSecondary)
                }

                // About section
                Section {
                    LabeledContent("Version") {
                        Text(Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "1.0")
                            .foregroundStyle(.ncSecondary)
                    }

                    LabeledContent("Build") {
                        Text(Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "1")
                            .foregroundStyle(.ncSecondary)
                    }

                    LabeledContent("Profile ID") {
                        Text(ProfileID.shared.id)
                            .foregroundStyle(.ncSecondary)
                            .font(.system(.caption, design: .monospaced))
                            .textSelection(.enabled)
                    }

                    LabeledContent("Instance ID") {
                        Text(appState.instanceId)
                            .foregroundStyle(.ncSecondary)
                            .font(.system(.caption, design: .monospaced))
                            .textSelection(.enabled)
                    }
                } header: {
                    Text("About")
                        .foregroundStyle(.ncSecondary)
                } footer: {
                    Text("Profile ID identifies your user account. Instance ID identifies this device installation.")
                        .foregroundStyle(.ncSecondary)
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
            .sheet(item: $sdToChangePassphrase) { sd in
                ChangePassphraseView(sd: sd)
            }
            .sheet(item: $sdToUnlock) { sd in
                UnlockSDView(sd: sd)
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
            .alert("Re-sync All Notes?", isPresented: $showingResyncConfirmation) {
                Button("Cancel", role: .cancel) { }
                Button("Re-sync", role: .destructive) {
                    showingResyncProgress = true
                    Task {
                        do {
                            try await syncService.resync()
                        } catch {
                            NSLog("[Settings] Re-sync failed: %@", error.localizedDescription)
                        }
                    }
                }
            } message: {
                Text("This will re-read all notes from storage files. The app will remain usable during the sync.")
            }
            .alert(
                diagnosticResultIsError ? "Sync Diagnostic Failed" : "Sync Diagnostic Written",
                isPresented: $showingDiagnosticResult
            ) {
                Button("OK", role: .cancel) { }
            } message: {
                Text(diagnosticResultMessage)
            }
            .sheet(isPresented: $showingResyncProgress) {
                NavigationStack {
                    SyncProgressView(syncService: syncService) {
                        showingResyncProgress = false
                    }
                    .navigationTitle("Re-syncing")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("Dismiss") {
                                showingResyncProgress = false
                            }
                        }
                    }
                }
            }
        }
        .onAppear {
            loadUserSettings()
            semanticSearchEnabled = (try? DatabaseManager.shared.isSemanticSearchEnabled()) ?? true
        }
    }

    // MARK: - User Settings Helpers

    /// Validate user handle according to desktop rules
    /// - Returns: Error message if invalid, nil if valid
    private func validateUserHandle(_ value: String) -> String? {
        if value.isEmpty {
            return nil // Empty is allowed (optional field)
        }
        if value.count > 20 {
            return "Handle must be 20 characters or less"
        }
        let regex = try! NSRegularExpression(pattern: "^[a-zA-Z0-9_]*$")
        let range = NSRange(location: 0, length: value.utf16.count)
        if regex.firstMatch(in: value, options: [], range: range) == nil {
            return "Invalid handle: use only letters, numbers, and underscores"
        }
        return nil
    }

    /// Load user settings from database
    private func loadUserSettings() {
        Task {
            do {
                let loadedUsername = try DatabaseManager.shared.getAppState(key: .username) ?? ""
                let loadedHandle = try DatabaseManager.shared.getAppState(key: .userHandle) ?? ""

                await MainActor.run {
                    username = loadedUsername
                    userHandle = loadedHandle
                    isLoadingUserSettings = false
                }
                NSLog("[SettingsView] Loaded user settings: username=\(loadedUsername.isEmpty ? "(empty)" : loadedUsername), handle=\(loadedHandle.isEmpty ? "(empty)" : loadedHandle)")
            } catch {
                NSLog("[SettingsView] Failed to load user settings: \(error)")
                await MainActor.run {
                    isLoadingUserSettings = false
                }
            }
        }
    }

    /// Write a sync diagnostic manifest for each registered storage directory
    private func writeSyncDiagnostic() {
        Task {
            var writtenPaths: [String] = []
            var firstError: Error?

            for dir in storageManager.registeredDirectories {
                guard let url = dir.url else { continue }
                do {
                    let writer = await SyncManifestWriter(
                        dbManager: DatabaseManager.shared, sdURL: url, sdId: dir.id)
                    let filePath = try await writer.write()
                    writtenPaths.append(filePath.lastPathComponent)
                } catch {
                    firstError = error
                    NSLog("[SettingsView] Sync diagnostic failed for SD %@: %@", dir.id, error.localizedDescription)
                }
            }

            await MainActor.run {
                if let error = firstError, writtenPaths.isEmpty {
                    diagnosticResultIsError = true
                    diagnosticResultMessage = error.localizedDescription
                } else {
                    diagnosticResultIsError = false
                    let count = writtenPaths.count
                    diagnosticResultMessage = "Wrote \(count) manifest\(count != 1 ? "s" : "") to the diagnostics folder in each storage location."
                }
                showingDiagnosticResult = true
            }
        }
    }

    /// Save user settings to database
    private func saveUserSettings() {
        Task {
            do {
                try DatabaseManager.shared.setAppState(key: .username, value: username)
                try DatabaseManager.shared.setAppState(key: .userHandle, value: userHandle)
                NSLog("[SettingsView] Saved user settings: username=\(username.isEmpty ? "(empty)" : username), handle=\(userHandle.isEmpty ? "(empty)" : userHandle)")
            } catch {
                NSLog("[SettingsView] Failed to save user settings: \(error)")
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

// Make BodyFontFamily work with @AppStorage
extension BodyFontFamily: RawRepresentable {
    init?(rawValue: String) {
        switch rawValue {
        case "System Default": self = .system
        case "Helvetica": self = .helvetica
        case "Verdana": self = .verdana
        case "Georgia": self = .georgia
        case "Times New Roman": self = .times
        case "Palatino": self = .palatino
        case "Monospace": self = .monospace
        default: self = .system
        }
    }
}

#Preview {
    SettingsView()
        .environmentObject(AppState())
}
