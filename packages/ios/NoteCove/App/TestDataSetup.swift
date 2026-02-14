import Foundation

/// Test data setup for UI tests
/// Copies a pre-populated test storage directory when app launches with --create-test-data argument
@MainActor
class TestDataSetup {

    static func createTestData() async throws {
        NSLog("[TestDataSetup] 🧪 Setting up test storage...")

        // Get documents directory
        guard let documentsURL = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first else {
            NSLog("[TestDataSetup] ❌ Could not get documents directory")
            return
        }

        let testStorageURL = documentsURL.appendingPathComponent("TestStorage")

        // Create basic storage directory structure
        try FileManager.default.createDirectory(at: testStorageURL, withIntermediateDirectories: true)
       
        // Create required subdirectories
        let foldersDir = testStorageURL.appendingPathComponent("folders")
        let tasksDir = testStorageURL.appendingPathComponent("tasks")
        let projectsDir = testStorageURL.appendingPathComponent("projects")
        
        try? FileManager.default.createDirectory(at: foldersDir, withIntermediateDirectories: true)
        try? FileManager.default.createDirectory(at: tasksDir, withIntermediateDirectories: true)
        try? FileManager.default.createDirectory(at: projectsDir, withIntermediateDirectories: true)

        NSLog("[TestDataSetup] Created test storage directory at: \(testStorageURL.path)")

        // Create or re-register the storage directory
        do {
            let storageInfo = try await StorageDirectoryManager.shared.createStorageDirectory(
                at: documentsURL,
                name: "TestStorage",
                type: "local"
            )

            // Set as active storage directory
            UserDefaults.standard.set(storageInfo.id, forKey: "activeStorageDirectoryId")
            try? DatabaseManager.shared.setActiveStorageDir(id: storageInfo.id)

            NSLog("[TestDataSetup] ✅ Test storage directory ready: \(storageInfo.id)")
            NSLog("[TestDataSetup] 📝 NOTE: Test data must be created manually on desktop and synced to this directory")
            NSLog("[TestDataSetup]    or the storage directory must be pre-populated with test CRDT files")
        } catch {
            NSLog("[TestDataSetup] ❌ Failed to set up test storage: \(error)")
        }
    }
}
