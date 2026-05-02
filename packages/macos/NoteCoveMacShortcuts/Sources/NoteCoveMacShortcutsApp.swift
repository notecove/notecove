import SwiftUI
import NoteCoveIntents

@main
struct NoteCoveMacShortcutsApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) var delegate

    var body: some Scene {
        // No visible windows — background companion app.
        // AppIntents are discovered by the system from this app bundle.
        Settings {
            EmptyView()
        }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, @unchecked Sendable {
    private let authManager = AuthManager()

    func applicationDidFinishLaunching(_ notification: Notification) {
        Task {
            await startCompanion()
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return false
    }

    // MARK: - Startup

    func startCompanion() async {
        do {
            guard let instance = try InstanceDiscovery(
                registryDirectory: InstanceDiscovery.defaultRegistryDirectory
            ).findAnyLiveInstance() else {
                return
            }

            let transport = NWConnectionTransport(socketPath: instance.socketPath)

            if !authManager.isAuthorized {
                let unauthClient = CLIAPIClient(transport: transport, bearerToken: "")
                try await authManager.performAuth(client: unauthClient)
            }

            guard let creds = authManager.loadCredentials() else { return }

            let client = CLIAPIClient(transport: transport, bearerToken: creds.sharedSecret)
            IntentDependencies.service = CLIIntentService(client: client)
        } catch {
            // Non-fatal: retry on next intent invocation
        }
    }
}
