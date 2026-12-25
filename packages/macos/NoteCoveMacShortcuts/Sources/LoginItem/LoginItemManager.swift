import ServiceManagement

/// Abstracts `SMAppService` so `LoginItemManager`'s decision logic is testable: the real API
/// requires a signed, installed app bundle and isn't exercisable in CI.
protocol LoginItemRegistering: Sendable {
    var status: SMAppService.Status { get }
    func register() throws
}

/// Registers the main app bundle (`NoteCoveMacShortcuts.app`) itself as a login item, via
/// `SMAppService.mainApp` — the lightest-weight option from the feasibility research (no separate
/// agent executable/launchd plist/XPC service target), so it keeps running across logins rather
/// than only for the lifetime of a single Shortcut-triggered launch.
struct MainAppLoginItemRegistrar: LoginItemRegistering {
    var status: SMAppService.Status { SMAppService.mainApp.status }

    func register() throws {
        try SMAppService.mainApp.register()
    }
}

/// Ensures the companion app is registered as a login item, called at the "first successful
/// companion-app auth" lifecycle point (`AppDelegate.startCompanion()`). Idempotent: registering
/// again once already `.enabled` is a no-op. `.requiresApproval` and `.notFound` are left for the
/// user/System Settings to resolve rather than retried — calling `register()` again wouldn't
/// change either outcome.
struct LoginItemManager {
    private let registrar: any LoginItemRegistering

    init(registrar: any LoginItemRegistering) {
        self.registrar = registrar
    }

    @discardableResult
    func ensureRegistered() throws -> SMAppService.Status {
        switch registrar.status {
        case .notRegistered:
            try registrar.register()
            return registrar.status
        case .enabled, .requiresApproval, .notFound:
            return registrar.status
        @unknown default:
            return registrar.status
        }
    }
}
