import ServiceManagement
import XCTest
@testable import NoteCoveMacShortcuts

/// Test double for `LoginItemRegistering`. The real `SMAppService` requires a signed, installed
/// app bundle and isn't exercisable in CI, so `LoginItemManager`'s decision logic (what to do for
/// each `SMAppService.Status`) is tested against this fake instead.
final class FakeLoginItemRegistrar: LoginItemRegistering, @unchecked Sendable {
    var status: SMAppService.Status
    var registerCallCount = 0
    var registerError: Error?

    init(status: SMAppService.Status) {
        self.status = status
    }

    func register() throws {
        registerCallCount += 1
        if let registerError {
            throw registerError
        }
        status = .enabled
    }
}

private struct SomeError: Error {}

/// Tests for `LoginItemManager.ensureRegistered()`: called at the "first successful
/// companion-app auth" lifecycle point (see `AppDelegate.startCompanion()`), per the parent
/// task's design — registering the main app as a login item so it keeps running across logins,
/// not just for the lifetime of a single Shortcut-triggered launch. The real login-at-boot
/// behavior is OS-level and isn't exercisable in CI; it belongs in the manual Verification
/// Strategy, not here.
final class LoginItemManagerTests: XCTestCase {
    func test_ensureRegistered_whenNotRegistered_callsRegister() throws {
        let registrar = FakeLoginItemRegistrar(status: .notRegistered)
        let manager = LoginItemManager(registrar: registrar)

        let result = try manager.ensureRegistered()

        XCTAssertEqual(registrar.registerCallCount, 1)
        XCTAssertEqual(result, .enabled)
    }

    func test_ensureRegistered_whenAlreadyEnabled_doesNotCallRegister() throws {
        let registrar = FakeLoginItemRegistrar(status: .enabled)
        let manager = LoginItemManager(registrar: registrar)

        let result = try manager.ensureRegistered()

        XCTAssertEqual(registrar.registerCallCount, 0)
        XCTAssertEqual(result, .enabled)
    }

    func test_ensureRegistered_whenRequiresApproval_doesNotCallRegisterAgain() throws {
        let registrar = FakeLoginItemRegistrar(status: .requiresApproval)
        let manager = LoginItemManager(registrar: registrar)

        let result = try manager.ensureRegistered()

        XCTAssertEqual(registrar.registerCallCount, 0)
        XCTAssertEqual(result, .requiresApproval)
    }

    func test_ensureRegistered_whenNotFound_doesNotCallRegister() throws {
        let registrar = FakeLoginItemRegistrar(status: .notFound)
        let manager = LoginItemManager(registrar: registrar)

        let result = try manager.ensureRegistered()

        XCTAssertEqual(registrar.registerCallCount, 0)
        XCTAssertEqual(result, .notFound)
    }

    func test_ensureRegistered_propagatesRegisterError() throws {
        let registrar = FakeLoginItemRegistrar(status: .notRegistered)
        registrar.registerError = SomeError()
        let manager = LoginItemManager(registrar: registrar)

        XCTAssertThrowsError(try manager.ensureRegistered())
    }
}
