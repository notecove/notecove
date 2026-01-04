# Phase 2: Activity Sync Infrastructure (Swift)

**Phase Progress:** `0%`

**Parent Plan:** [PLAN.md](./PLAN.md)

## Overview

Create Swift equivalents of desktop's ActivitySync system to read other instances' activity logs and detect which notes have changed.

---

## 2.1: Create ActivitySync.swift class

**Status:** 🟥 To Do

### Implementation Details

Port the core logic from `packages/shared/src/storage/activity-sync.ts` to Swift:

```swift
// ActivitySync.swift
import Foundation

struct ParsedActivityFilename {
    let filename: String
    let profileId: String?
    let instanceId: String
}

class ActivitySync {
    private var lastSeenLineCount: [String: Int] = [:] // instanceId -> line count
    private let ownInstanceId: String
    private let ownProfileId: String
    private let activityDir: URL

    init(activityDir: URL, ownInstanceId: String, ownProfileId: String) {
        self.activityDir = activityDir
        self.ownInstanceId = ownInstanceId
        self.ownProfileId = ownProfileId
    }

    /// Parse activity log filename to extract profile and instance IDs.
    /// Supports three formats:
    /// - New: {profileId}.{instanceId}.log
    /// - Old: {profileId}_{instanceId}.log
    /// - Oldest: {instanceId}.log
    func parseActivityFilename(_ filename: String) -> ParsedActivityFilename? {
        guard filename.hasSuffix(".log") else { return nil }
        let baseName = String(filename.dropLast(4))

        // Helper to check valid ID length
        func isValidIdLength(_ s: String) -> Bool {
            return s.count == 22 || s.count == 36 || s.hasPrefix("ios-")
        }

        // Try new format: {profileId}.{instanceId}.log
        if let dotIndex = baseName.lastIndex(of: ".") {
            let firstPart = String(baseName[..<dotIndex])
            let secondPart = String(baseName[baseName.index(after: dotIndex)...])
            if isValidIdLength(firstPart) && isValidIdLength(secondPart) {
                return ParsedActivityFilename(
                    filename: filename,
                    profileId: firstPart,
                    instanceId: secondPart
                )
            }
        }

        // Try old format: {profileId}_{instanceId}.log
        if let underscoreIndex = baseName.lastIndex(of: "_") {
            let firstPart = String(baseName[..<underscoreIndex])
            let secondPart = String(baseName[baseName.index(after: underscoreIndex)...])
            if isValidIdLength(firstPart) && isValidIdLength(secondPart) {
                return ParsedActivityFilename(
                    filename: filename,
                    profileId: firstPart,
                    instanceId: secondPart
                )
            }
        }

        // Oldest format: {instanceId}.log
        return ParsedActivityFilename(
            filename: filename,
            profileId: nil,
            instanceId: baseName
        )
    }

    /// Sync from other instances' activity logs.
    /// Returns set of affected note IDs.
    func syncFromOtherInstances() -> Set<String> {
        var affectedNotes = Set<String>()

        let fileManager = FileManager.default
        guard let files = try? fileManager.contentsOfDirectory(atPath: activityDir.path) else {
            print("[ActivitySync] Failed to list activity directory")
            return affectedNotes
        }

        for file in files {
            guard let parsed = parseActivityFilename(file) else { continue }

            // Skip our own log file
            if parsed.instanceId == ownInstanceId ||
               (parsed.profileId != nil && parsed.profileId == ownProfileId) {
                continue
            }

            let otherInstanceId = parsed.instanceId
            let filePath = activityDir.appendingPathComponent(file)

            guard let content = try? String(contentsOf: filePath, encoding: .utf8) else {
                print("[ActivitySync] Failed to read \(file)")
                continue
            }

            // Split by newlines, handle incomplete last line
            var allLines = content.split(separator: "\n", omittingEmptySubsequences: false).map(String.init)
            let hasTrailingNewline = content.hasSuffix("\n")

            // If no trailing newline, the last line is incomplete
            if !hasTrailingNewline && !allLines.isEmpty {
                allLines.removeLast()
            }
            let lines = allLines.filter { !$0.isEmpty }

            guard !lines.isEmpty else { continue }

            let lastSeenCount = lastSeenLineCount[otherInstanceId] ?? 0

            print("[ActivitySync] Reading \(file): \(lines.count) lines, lastSeenCount=\(lastSeenCount), newLines=\(lines.count - lastSeenCount)")

            // Gap detection: file was compacted/truncated
            if lines.count < lastSeenCount && lastSeenCount > 0 {
                print("[ActivitySync] File compaction detected for \(otherInstanceId)")
                // Would trigger full scan in production
                lastSeenLineCount[otherInstanceId] = lines.count
                continue
            }

            // Process only new lines
            let newLines = lines.suffix(from: min(lastSeenCount, lines.count))

            for line in newLines {
                let parts = line.split(separator: "|").map(String.init)
                guard parts.count >= 2, let noteId = parts.first, !noteId.isEmpty else {
                    continue
                }
                affectedNotes.insert(noteId)
            }

            // Update watermark
            if lines.count > lastSeenCount {
                lastSeenLineCount[otherInstanceId] = lines.count
            }
        }

        return affectedNotes
    }

    /// Reset watermark tracking (for testing)
    func resetWatermarks() {
        lastSeenLineCount.removeAll()
    }
}
```

### Key Methods

1. **parseActivityFilename**: Parse `{profileId}.{instanceId}.log` format
2. **syncFromOtherInstances**: Read activity logs, return affected note IDs
3. **Watermark tracking**: Track line count per instance to avoid re-processing

### Test Cases

- [ ] Parse new format: `profile-abc.instance-xyz.log`
- [ ] Parse old format: `profile-abc_instance-xyz.log`
- [ ] Parse oldest format: `instance-xyz.log`
- [ ] Skip own activity log by profileId match
- [ ] Skip own activity log by instanceId match
- [ ] Return new note IDs from activity log
- [ ] Handle file compaction (line count decreased)
- [ ] Handle incomplete lines (no trailing newline)

---

## 2.2: Create ActivityMonitor.swift (3-second polling)

**Status:** 🟥 To Do

### Implementation Details

```swift
// ActivityMonitor.swift
import Foundation
import Combine

@MainActor
class ActivityMonitor: ObservableObject {
    static let shared = ActivityMonitor()

    private var pollingTimer: Timer?
    private var activitySync: ActivitySync?
    private var cancellables = Set<AnyCancellable>()

    let pollingInterval: TimeInterval = 3.0

    /// Callback when notes are detected as changed
    var onNotesChanged: ((Set<String>) -> Void)?

    private init() {
        setupLifecycleObservers()
    }

    private func setupLifecycleObservers() {
        NotificationCenter.default.publisher(for: UIApplication.willResignActiveNotification)
            .sink { [weak self] _ in
                self?.stopPolling()
            }
            .store(in: &cancellables)

        NotificationCenter.default.publisher(for: UIApplication.didBecomeActiveNotification)
            .sink { [weak self] _ in
                self?.startPolling()
            }
            .store(in: &cancellables)
    }

    /// Configure with storage directory info
    func configure(activityDir: URL, ownInstanceId: String, ownProfileId: String) {
        activitySync = ActivitySync(
            activityDir: activityDir,
            ownInstanceId: ownInstanceId,
            ownProfileId: ownProfileId
        )
    }

    func startPolling() {
        guard activitySync != nil else {
            print("[ActivityMonitor] Not configured, skipping start")
            return
        }

        stopPolling() // Clean up any existing timer

        // Immediate check
        checkForChanges()

        // Start periodic polling
        pollingTimer = Timer.scheduledTimer(withTimeInterval: pollingInterval, repeats: true) { [weak self] _ in
            Task { @MainActor in
                self?.checkForChanges()
            }
        }

        print("[ActivityMonitor] Started polling (interval: \(pollingInterval)s)")
    }

    func stopPolling() {
        pollingTimer?.invalidate()
        pollingTimer = nil
        print("[ActivityMonitor] Stopped polling")
    }

    private func checkForChanges() {
        guard let activitySync = activitySync else { return }

        let affectedNotes = activitySync.syncFromOtherInstances()

        if !affectedNotes.isEmpty {
            print("[ActivityMonitor] Detected changes in \(affectedNotes.count) notes")
            onNotesChanged?(affectedNotes)
        }
    }
}
```

### Lifecycle Handling

- Start polling when app enters foreground
- Stop polling when app enters background
- Resume with immediate check on foreground

### Test Cases

- [ ] Timer fires every 3 seconds
- [ ] Stops on background
- [ ] Resumes on foreground
- [ ] Immediate check on resume
- [ ] Triggers callback with affected note IDs

---

## 2.3: Integrate ActivitySync with BackgroundSyncService

**Status:** 🟥 To Do

### Implementation Details

Connect ActivityMonitor to BackgroundSyncService:

```swift
// In AppState or appropriate initialization location
func setupActivityMonitoring() {
    guard let sdPath = StorageDirectoryManager.shared.currentSDPath else {
        return
    }

    let activityDir = sdPath.appendingPathComponent("activity")
    let instanceId = ActivityLogger.shared.instanceId
    let profileId = SharedProfileSettings.shared.profileId ?? ""

    ActivityMonitor.shared.configure(
        activityDir: activityDir,
        ownInstanceId: instanceId,
        ownProfileId: profileId
    )

    ActivityMonitor.shared.onNotesChanged = { noteIds in
        Task {
            await BackgroundSyncService.shared.syncChangedNotes(Array(noteIds))
        }
    }

    ActivityMonitor.shared.startPolling()
}
```

### Notification for UI Updates

```swift
// Add notification name
extension Notification.Name {
    static let noteDidSyncFromOtherInstance = Notification.Name("NoteCove.noteDidSyncFromOtherInstance")
}

// In BackgroundSyncService, after syncing each note:
NotificationCenter.default.post(
    name: .noteDidSyncFromOtherInstance,
    object: nil,
    userInfo: ["noteId": noteId]
)
```

### Test Cases

- [ ] ActivityMonitor configured with correct paths
- [ ] Changed notes trigger BackgroundSyncService
- [ ] Database gets updated with new content
- [ ] Notification is posted with correct noteIds
- [ ] No duplicate processing of same changes

---

## Files to Create/Modify

### New Files

- `packages/ios/NoteCove/Storage/ActivitySync.swift`
- `packages/ios/NoteCove/Storage/ActivityMonitor.swift`

### Modified Files

- `packages/ios/NoteCove/NoteCoveApp.swift` or `AppState.swift` - Initialize ActivityMonitor
- `packages/ios/NoteCove/Storage/BackgroundSyncService.swift` - Post notifications

---

## Dependencies

- Needs access to `profileId` from SharedProfileSettings
- Needs access to `instanceId` from ActivityLogger
- Needs access to current storage directory path from StorageDirectoryManager

---

## Data Flow

```
[Other Instance writes activity log]
         │
         ▼
[activity/{profileId}.{instanceId}.log]
         │
         ▼ ActivityMonitor polls (3s)
[ActivitySync.syncFromOtherInstances()]
         │
         ▼ returns Set<noteId>
[ActivityMonitor.onNotesChanged callback]
         │
         ▼
[BackgroundSyncService.syncChangedNotes()]
         │
         ▼
[CRDTManager.loadNoteInfo() + Database update]
         │
         ▼
[Post .noteDidSyncFromOtherInstance notification]
```
