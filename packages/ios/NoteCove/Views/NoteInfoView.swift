import SwiftUI
import CryptoKit

/// Data model for note information (matches desktop's NoteInfo interface)
struct NoteInfoData: Identifiable {
    let id: String
    let title: String
    let sdId: String
    let sdName: String
    let sdPath: String
    let folderId: String?
    let folderName: String?
    let fullFolderPath: String
    let created: Int64
    let modified: Int64
    let characterCount: Int
    let wordCount: Int
    let paragraphCount: Int
    let vectorClock: [String: VectorClockEntry]
    let documentHash: String
    let crdtUpdateCount: Int
    let noteDirPath: String
    let totalFileSize: Int64
    let logFileCount: Int
    let snapshotCount: Int
    let deleted: Bool
    let pinned: Bool
}

/// Note Info View - displays comprehensive information about a note
/// Matches desktop's NoteInfoWindow component
struct NoteInfoView: View {
    let noteId: String
    @EnvironmentObject private var crdtManager: CRDTManager
    @State private var noteInfo: NoteInfoData?
    @State private var loading = true
    @State private var loadingFileStats = true
    @State private var error: String?
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Group {
                if loading {
                    ProgressView("Loading...")
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else if let error = error {
                    VStack {
                        Text("Error")
                            .font(.headline)
                        Text(error)
                            .foregroundColor(.red)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else if let info = noteInfo {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 20) {
                            basicInfoSection(info)
                            Divider()
                            timestampsSection(info)
                            Divider()
                            statisticsSection(info)
                            Divider()
                            advancedSection(info)
                        }
                        .padding()
                    }
                } else {
                    Text("Note not found")
                        .foregroundColor(.ncSecondary)
                }
            }
            .navigationTitle("Note Info")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") {
                        dismiss()
                    }
                }
            }
        }
        .task {
            // Load basic info immediately from DB (fast)
            await loadBasicInfo()
            // Then load file stats in background (slow)
            await loadFileStats()
        }
    }

    // MARK: - Sections

    @ViewBuilder
    private func basicInfoSection(_ info: NoteInfoData) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Basic Information")
                .font(.headline)
                .foregroundColor(.primary)
                .accessibilityAddTraits(.isHeader)

            InfoRow(label: "Title", value: info.title)

            InfoRow(label: "Note ID", value: info.id, monospace: true, copyable: true)

            VStack(alignment: .leading, spacing: 4) {
                Text("Storage Directory")
                    .font(.caption)
                    .foregroundColor(.ncSecondary)
                Text(info.sdName)
                    .font(.body)
                Text(info.sdPath)
                    .font(.caption)
                    .foregroundColor(.ncSecondary)
                    .lineLimit(2)
            }

            InfoRow(label: "Folder", value: info.fullFolderPath.isEmpty ? "Root" : info.fullFolderPath)
        }
    }

    @ViewBuilder
    private func timestampsSection(_ info: NoteInfoData) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Timestamps")
                .font(.headline)
                .foregroundColor(.primary)
                .accessibilityAddTraits(.isHeader)

            InfoRow(label: "Created", value: formatDate(info.created))
            InfoRow(label: "Last Modified", value: formatDate(info.modified))
        }
    }

    @ViewBuilder
    private func statisticsSection(_ info: NoteInfoData) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Document Statistics")
                .font(.headline)
                .foregroundColor(.primary)
                .accessibilityAddTraits(.isHeader)

            InfoRow(label: "Characters", value: formatNumber(info.characterCount))
            InfoRow(label: "Words", value: formatNumber(info.wordCount))
            InfoRow(label: "Paragraphs", value: formatNumber(info.paragraphCount))
        }
    }

    @ViewBuilder
    private func advancedSection(_ info: NoteInfoData) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Advanced Information")
                .font(.headline)
                .foregroundColor(.primary)
                .accessibilityAddTraits(.isHeader)

            // Vector Clock
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text("Vector Clock")
                        .font(.caption)
                        .foregroundColor(.ncSecondary)
                    Spacer()
                    Button {
                        copyToClipboard(vectorClockJson(info.vectorClock))
                    } label: {
                        Image(systemName: "doc.on.doc")
                            .font(.caption)
                    }
                    .accessibilityLabel("Copy vector clock")
                    .accessibilityHint("Double tap to copy vector clock JSON to clipboard")
                }

                if info.vectorClock.isEmpty {
                    Text("(empty)")
                        .font(.caption)
                        .foregroundColor(.ncSecondary)
                        .italic()
                } else {
                    ForEach(Array(info.vectorClock.keys.sorted()), id: \.self) { instanceId in
                        if let entry = info.vectorClock[instanceId] {
                            VectorClockEntryView(instanceId: instanceId, entry: entry)
                        }
                    }
                }
            }

            InfoRow(label: "Document Hash", value: info.documentHash.isEmpty ? "—" : info.documentHash, monospace: true, copyable: !info.documentHash.isEmpty)
            InfoRow(label: "CRDT Update Count", value: formatNumber(info.crdtUpdateCount))

            // File stats - show loading or values
            if loadingFileStats {
                HStack {
                    Text("Log Files")
                        .font(.caption)
                        .foregroundColor(.ncSecondary)
                    Spacer()
                    ProgressView()
                        .scaleEffect(0.7)
                }
            } else {
                InfoRow(label: "Log Files", value: formatNumber(info.logFileCount))
                InfoRow(label: "Snapshots", value: formatNumber(info.snapshotCount))
                InfoRow(label: "Total File Size", value: formatFileSize(info.totalFileSize))
            }

            InfoRow(label: "Note Directory", value: info.noteDirPath, monospace: true, copyable: true)

            // Status chips
            VStack(alignment: .leading, spacing: 4) {
                Text("Status")
                    .font(.caption)
                    .foregroundColor(.ncSecondary)
                HStack(spacing: 8) {
                    if info.deleted {
                        StatusChip(text: "Deleted", color: .red)
                    }
                    if info.pinned {
                        StatusChip(text: "Pinned", color: .blue)
                    }
                    if !info.deleted && !info.pinned {
                        StatusChip(text: "Active", color: .green)
                    }
                }
            }
        }
    }

    // MARK: - Data Loading

    /// Load basic info from DB - this is fast and shows UI immediately
    private func loadBasicInfo() async {
        loading = true
        loadingFileStats = true
        error = nil

        do {
            let info = try await fetchBasicNoteInfo(noteId: noteId)
            await MainActor.run {
                noteInfo = info
                loading = false
            }
        } catch {
            await MainActor.run {
                self.error = error.localizedDescription
                loading = false
                loadingFileStats = false
            }
        }
    }

    /// Load file statistics in background - this is slow (file system ops)
    private func loadFileStats() async {
        guard let currentInfo = noteInfo else { return }

        let stats = await fetchFileStats(noteDirPath: currentInfo.noteDirPath)

        await MainActor.run {
            // Update noteInfo with file stats
            noteInfo = NoteInfoData(
                id: currentInfo.id,
                title: currentInfo.title,
                sdId: currentInfo.sdId,
                sdName: currentInfo.sdName,
                sdPath: currentInfo.sdPath,
                folderId: currentInfo.folderId,
                folderName: currentInfo.folderName,
                fullFolderPath: currentInfo.fullFolderPath,
                created: currentInfo.created,
                modified: currentInfo.modified,
                characterCount: currentInfo.characterCount,
                wordCount: currentInfo.wordCount,
                paragraphCount: currentInfo.paragraphCount,
                vectorClock: currentInfo.vectorClock,
                documentHash: currentInfo.documentHash,
                crdtUpdateCount: currentInfo.crdtUpdateCount,
                noteDirPath: currentInfo.noteDirPath,
                totalFileSize: stats.totalFileSize,
                logFileCount: stats.logFileCount,
                snapshotCount: stats.snapshotCount,
                deleted: currentInfo.deleted,
                pinned: currentInfo.pinned
            )
            loadingFileStats = false
        }
    }

    /// Fetch basic note info from DB (fast)
    private func fetchBasicNoteInfo(noteId: String) async throws -> NoteInfoData {
        let dbManager = DatabaseManager.shared
        let storageManager = StorageDirectoryManager.shared

        // Get note from database
        guard let note = try dbManager.fetchNote(id: noteId) else {
            throw NSError(domain: "NoteInfo", code: 404, userInfo: [NSLocalizedDescriptionKey: "Note not found"])
        }

        // Get storage directory info
        let sdName: String
        let sdPath: String
        if let sd = storageManager.getDirectory(id: note.sdId) {
            sdName = sd.name
            sdPath = sd.url?.path ?? ""
        } else if let activeDir = storageManager.activeDirectory {
            sdName = activeDir.name
            sdPath = activeDir.url?.path ?? ""
        } else {
            sdName = "Unknown"
            sdPath = ""
        }

        // Get folder path - only fetch the specific folder chain, not all folders
        let fullFolderPath = buildFolderPathEfficient(folderId: note.folderId)

        // Get note directory path
        let noteDirPath: String
        if !sdPath.isEmpty {
            noteDirPath = URL(fileURLWithPath: sdPath).appendingPathComponent("notes/\(noteId)").path
        } else {
            noteDirPath = ""
        }

        // Get vector clock and stats from live note or DB cache
        var vectorClock: [String: VectorClockEntry] = [:]
        var documentHash = ""
        var crdtUpdateCount = 0

        // Try to get live vector clock from open note first
        if let liveClockJson = await crdtManager.getVectorClock(noteId: noteId) {
            parseVectorClock(liveClockJson, into: &vectorClock, updateCount: &crdtUpdateCount)

            // Get document hash from live state (SHA256, first 16 hex chars - matches desktop)
            if let stateBase64 = await crdtManager.getDocumentState(noteId: noteId),
               let stateData = Data(base64Encoded: stateBase64) {
                documentHash = sha256Hash(stateData)
            }
        }

        // Fall back to DB cache if no live data
        if vectorClock.isEmpty,
           let syncState = try? dbManager.fetchNoteSyncState(noteId: noteId, sdId: note.sdId) {
            parseVectorClock(syncState.vectorClock, into: &vectorClock, updateCount: &crdtUpdateCount)
            documentHash = sha256Hash(syncState.documentState)
        }

        // Get content statistics from note content (already in DB)
        let contentText = note.contentText
        let characterCount = contentText.count
        let wordCount = contentText.split { $0.isWhitespace || $0.isNewline }.count
        let paragraphCount = max(1, contentText.components(separatedBy: "\n\n").filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }.count)

        return NoteInfoData(
            id: note.id,
            title: note.title,
            sdId: note.sdId,
            sdName: sdName,
            sdPath: sdPath,
            folderId: note.folderId,
            folderName: nil,
            fullFolderPath: fullFolderPath,
            created: note.created,
            modified: note.modified,
            characterCount: characterCount,
            wordCount: wordCount,
            paragraphCount: paragraphCount,
            vectorClock: vectorClock,
            documentHash: documentHash,
            crdtUpdateCount: crdtUpdateCount,
            noteDirPath: noteDirPath,
            totalFileSize: 0,  // Will be loaded async
            logFileCount: 0,   // Will be loaded async
            snapshotCount: 0,  // Will be loaded async
            deleted: note.deleted,
            pinned: note.pinned
        )
    }

    /// File stats result
    private struct FileStats {
        var totalFileSize: Int64 = 0
        var logFileCount: Int = 0
        var snapshotCount: Int = 0
    }

    /// Fetch file statistics from disk (slow - runs in background)
    private func fetchFileStats(noteDirPath: String) async -> FileStats {
        guard !noteDirPath.isEmpty else { return FileStats() }

        return await Task.detached(priority: .utility) {
            var stats = FileStats()

            let logsDir = URL(fileURLWithPath: noteDirPath).appendingPathComponent("logs")
            let snapshotsDir = URL(fileURLWithPath: noteDirPath).appendingPathComponent("snapshots")

            if let logFiles = try? FileManager.default.contentsOfDirectory(at: logsDir, includingPropertiesForKeys: [.fileSizeKey]) {
                stats.logFileCount = logFiles.filter { $0.pathExtension == "crdtlog" }.count
                for file in logFiles {
                    if let size = try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize {
                        stats.totalFileSize += Int64(size)
                    }
                }
            }

            if let snapshots = try? FileManager.default.contentsOfDirectory(at: snapshotsDir, includingPropertiesForKeys: [.fileSizeKey]) {
                stats.snapshotCount = snapshots.filter { $0.pathExtension == "snapshot" }.count
                for file in snapshots {
                    if let size = try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize {
                        stats.totalFileSize += Int64(size)
                    }
                }
            }

            return stats
        }.value
    }

    /// Parse vector clock JSON into dictionary
    private func parseVectorClock(_ json: String, into vectorClock: inout [String: VectorClockEntry], updateCount: inout Int) {
        guard let clockData = json.data(using: .utf8),
              let clockDict = try? JSONSerialization.jsonObject(with: clockData) as? [String: [String: Any]] else {
            return
        }

        for (instanceId, entry) in clockDict {
            if let seq = entry["sequence"] as? Int,
               let offset = entry["offset"] as? Int,
               let file = entry["file"] as? String {
                vectorClock[instanceId] = VectorClockEntry(sequence: seq, offset: offset, file: file)
                updateCount += seq
            }
        }
    }

    /// Build folder path efficiently by walking up the tree
    private func buildFolderPathEfficient(folderId: String?) -> String {
        guard let folderId = folderId else { return "" }

        let dbManager = DatabaseManager.shared
        var path: [String] = []
        var currentId: String? = folderId

        // Walk up the folder tree
        while let id = currentId {
            guard let folder = try? dbManager.fetchFolder(id: id) else { break }
            path.insert(folder.name, at: 0)
            currentId = folder.parentId
        }

        return path.joined(separator: " / ")
    }

    // MARK: - Hashing

    /// Compute SHA256 hash and return first 16 hex characters (matches desktop format)
    private func sha256Hash(_ data: Data) -> String {
        let hash = SHA256.hash(data: data)
        return hash.prefix(8).map { String(format: "%02x", $0) }.joined()
    }

    // MARK: - Formatting Helpers

    private func formatDate(_ timestamp: Int64) -> String {
        let date = Date(timeIntervalSince1970: TimeInterval(timestamp) / 1000)
        let formatter = DateFormatter()
        formatter.dateStyle = .medium
        formatter.timeStyle = .medium
        return formatter.string(from: date)
    }

    private func formatNumber(_ value: Int) -> String {
        let formatter = NumberFormatter()
        formatter.numberStyle = .decimal
        return formatter.string(from: NSNumber(value: value)) ?? "\(value)"
    }

    private func formatFileSize(_ bytes: Int64) -> String {
        let formatter = ByteCountFormatter()
        formatter.countStyle = .file
        return formatter.string(fromByteCount: bytes)
    }

    private func vectorClockJson(_ clock: [String: VectorClockEntry]) -> String {
        var dict: [String: [String: Any]] = [:]
        for (key, entry) in clock {
            dict[key] = ["sequence": entry.sequence, "offset": entry.offset, "file": entry.file]
        }
        if let data = try? JSONSerialization.data(withJSONObject: dict, options: .prettyPrinted),
           let str = String(data: data, encoding: .utf8) {
            return str
        }
        return "{}"
    }

    private func copyToClipboard(_ text: String) {
        UIPasteboard.general.string = text
    }
}

// MARK: - Supporting Views

struct InfoRow: View {
    let label: String
    let value: String
    var monospace: Bool = false
    var copyable: Bool = false

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label)
                .font(.caption)
                .foregroundColor(.ncSecondary)
            HStack {
                Text(value)
                    .font(monospace ? .system(.body, design: .monospaced) : .body)
                    .lineLimit(monospace ? 2 : nil)
                if copyable {
                    Spacer()
                    Button {
                        UIPasteboard.general.string = value
                    } label: {
                        Image(systemName: "doc.on.doc")
                            .font(.caption)
                    }
                    .accessibilityLabel("Copy \(label)")
                    .accessibilityHint("Double tap to copy \(label) to clipboard")
                }
            }
        }
    }
}

struct VectorClockEntryView: View {
    let instanceId: String
    let entry: VectorClockEntry

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(instanceId)
                .font(.system(.caption2, design: .monospaced))
                .foregroundColor(.ncSecondary)
                .lineLimit(1)
            Text("seq: \(entry.sequence), offset: \(entry.offset)")
                .font(.system(.caption, design: .monospaced))
            Text(entry.file)
                .font(.system(.caption2, design: .monospaced))
                .foregroundColor(.ncSecondary)
                .lineLimit(1)
        }
        .padding(8)
        .background(Color(.systemGray6))
        .cornerRadius(6)
    }
}

struct StatusChip: View {
    let text: String
    let color: Color

    var body: some View {
        Text(text)
            .font(.caption)
            .fontWeight(.medium)
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .background(color.opacity(0.2))
            .foregroundColor(color)
            .cornerRadius(12)
    }
}

#Preview {
    NoteInfoView(noteId: "preview-note-id")
}
