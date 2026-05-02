import XCTest
@testable import NoteCoveMacShortcuts

// MARK: - AuthManagerTests

final class AuthManagerTests: XCTestCase {

    // Use a test-specific service name so tests don't touch the real Keychain item
    private let testService = "io.notecove.NoteCoveMacShortcuts.test-\(UUID().uuidString)"
    private var authManager: AuthManager!

    override func setUp() async throws {
        authManager = AuthManager(keychainService: testService)
    }

    override func tearDown() async throws {
        // Clean up any keychain items written during this test
        authManager.deleteCredentials()
    }

    // MARK: - Keychain round-trip

    func test_saveAndLoadCredentials_roundTrips() throws {
        try authManager.saveCredentials(profileId: "profile-1", sharedSecret: "secret-abc")
        let creds = authManager.loadCredentials()
        XCTAssertEqual(creds?.profileId, "profile-1")
        XCTAssertEqual(creds?.sharedSecret, "secret-abc")
    }

    func test_loadCredentials_returnsNilWhenNoneStored() {
        let creds = authManager.loadCredentials()
        XCTAssertNil(creds)
    }

    func test_deleteCredentials_removesStoredItem() throws {
        try authManager.saveCredentials(profileId: "p1", sharedSecret: "s1")
        authManager.deleteCredentials()
        XCTAssertNil(authManager.loadCredentials())
    }

    func test_saveCredentials_overwritesPreviousEntry() throws {
        try authManager.saveCredentials(profileId: "p1", sharedSecret: "first")
        try authManager.saveCredentials(profileId: "p1", sharedSecret: "second")
        let creds = authManager.loadCredentials()
        XCTAssertEqual(creds?.sharedSecret, "second")
    }

    func test_isAuthorized_trueWhenCredentialsExist() throws {
        XCTAssertFalse(authManager.isAuthorized)
        try authManager.saveCredentials(profileId: "p1", sharedSecret: "s1")
        XCTAssertTrue(authManager.isAuthorized)
    }

    // MARK: - Auth flow (uses MockHTTPTransport)

    func test_performAuth_storesReturnedSecret() async throws {
        let transport = MockHTTPTransport(
            status: 200,
            json: ["sharedSecret": "new-secret-xyz", "profileId": "profile-99"]
        )
        let client = CLIAPIClient(transport: transport, bearerToken: "")
        try await authManager.performAuth(client: client)
        let creds = authManager.loadCredentials()
        XCTAssertEqual(creds?.sharedSecret, "new-secret-xyz")
        XCTAssertEqual(creds?.profileId, "profile-99")
    }

    func test_performAuth_callsAuthEndpoint() async throws {
        let transport = MockHTTPTransport(
            status: 200,
            json: ["sharedSecret": "s", "profileId": "p"]
        )
        let client = CLIAPIClient(transport: transport, bearerToken: "")
        try await authManager.performAuth(client: client)
        XCTAssertEqual(transport.lastRequest?.path, "/cli/auth")
        XCTAssertEqual(transport.lastRequest?.method, "POST")
    }

    func test_performAuth_throws_whenServerReturns403() async throws {
        let transport = MockHTTPTransport(status: 403, json: ["error": "denied"])
        let client = CLIAPIClient(transport: transport, bearerToken: "")
        do {
            try await authManager.performAuth(client: client)
            XCTFail("Expected throw")
        } catch AuthError.denied {
            // expected
        }
    }

    func test_performAuth_throws_whenNoInstance() async throws {
        let transport = MockHTTPTransport(status: 503, json: ["error": "unavailable"])
        let client = CLIAPIClient(transport: transport, bearerToken: "")
        do {
            try await authManager.performAuth(client: client)
            XCTFail("Expected throw")
        } catch {
            // any error is acceptable when service unavailable
        }
    }
}
