import SwiftUI
import AppIntents
import NoteCoveIntents
import os.log

private let logger = Logger(subsystem: "io.notecove.NoteCoveMacShortcuts", category: "Companion")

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
    private let loginItemManager = LoginItemManager(registrar: MainAppLoginItemRegistrar())

    func applicationDidFinishLaunching(_ notification: Notification) {
        logger.info("applicationDidFinishLaunching")
        // Register on-demand initializer so perform() can trigger auth if the companion
        // started before Electron registered its instance.
        IntentDependencies.ensureService = { [self] in
            logger.info("ensureService called")
            await self.startCompanion()
        }
        // Synchronously initialize service from cached credentials before scheduling the
        // async startCompanion() task. This eliminates the race condition where Shortcuts
        // calls perform() before the async task sets IntentDependencies.service.
        tryInitializeServiceFromCache()
        logger.info("tryInitializeServiceFromCache done, service=\(IntentDependencies.service != nil ? "set" : "nil")")
        // Force Shortcuts to re-read this app's intent metadata (including icon).
        NoteCoveShortcutsMac.updateAppShortcutParameters()
        Task {
            await startCompanion()
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return false
    }

    // MARK: - Startup

    /// Synchronously sets the service from cached Keychain credentials if a live Electron
    /// instance is available. Safe to call from applicationDidFinishLaunching because
    /// NWConnectionTransport is lazy — the socket connection is only opened on first send().
    private func tryInitializeServiceFromCache() {
        guard authManager.isAuthorized,
              let creds = authManager.loadCredentials(),
              let instance = try? InstanceDiscovery(
                  registryDirectory: InstanceDiscovery.defaultRegistryDirectory
              ).findAnyLiveInstance() else {
            return
        }
        let transport = NWConnectionTransport(socketPath: instance.socketPath)
        let client = CLIAPIClient(transport: transport, bearerToken: creds.sharedSecret)
        IntentDependencies.service = CLIIntentService(client: client)
    }

    func startCompanion() async {
        logger.info("startCompanion: begin")
        do {
            guard let instance = try InstanceDiscovery(
                registryDirectory: InstanceDiscovery.defaultRegistryDirectory
            ).findAnyLiveInstance() else {
                logger.warning("startCompanion: no live instance found")
                return
            }
            logger.info("startCompanion: found instance \(instance.instanceId)")

            let transport = NWConnectionTransport(socketPath: instance.socketPath)

            if !authManager.isFullyAuthorized {
                logger.info("startCompanion: not fully authorized (missing or under-scoped credentials), performing auth")
                let unauthClient = CLIAPIClient(transport: transport, bearerToken: "")
                try await authManager.performAuth(client: unauthClient, profileId: instance.profileId)
                logger.info("startCompanion: auth complete")
            } else {
                logger.info("startCompanion: already authorized")
            }

            guard let creds = authManager.loadCredentials() else {
                logger.error("startCompanion: loadCredentials returned nil after auth")
                return
            }

            let client = CLIAPIClient(transport: transport, bearerToken: creds.sharedSecret)
            IntentDependencies.service = CLIIntentService(client: client)
            logger.info("startCompanion: service set successfully")

            do {
                let status = try loginItemManager.ensureRegistered()
                logger.info("startCompanion: login item status \(String(describing: status))")
            } catch {
                logger.error("startCompanion: login item registration failed \(error)")
            }
        } catch {
            logger.error("startCompanion: error \(error)")
        }
    }
}
