import Security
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
        try authManager.saveCredentials(profileId: "profile-1", sharedSecret: "secret-abc", hasEventsAccess: true)
        let creds = authManager.loadCredentials()
        XCTAssertEqual(creds?.profileId, "profile-1")
        XCTAssertEqual(creds?.sharedSecret, "secret-abc")
    }

    func test_loadCredentials_returnsNilWhenNoneStored() {
        let creds = authManager.loadCredentials()
        XCTAssertNil(creds)
    }

    func test_deleteCredentials_removesStoredItem() throws {
        try authManager.saveCredentials(profileId: "p1", sharedSecret: "s1", hasEventsAccess: true)
        authManager.deleteCredentials()
        XCTAssertNil(authManager.loadCredentials())
    }

    func test_isAuthorized_returnsFalseInitially() {
        XCTAssertFalse(authManager.isAuthorized)
    }

    func test_isAuthorized_returnsTrueAfterSave() throws {
        try authManager.saveCredentials(profileId: "p1", sharedSecret: "s1", hasEventsAccess: true)
        XCTAssertTrue(authManager.isAuthorized)
    }

    // MARK: - Auth flow (uses MockHTTPTransport)

    func test_performAuth_storesReturnedSecret() async throws {
        // Desktop response only includes sharedSecret; profileId comes from the caller (instance info).
        let transport = MockHTTPTransport(
            status: 200,
            json: ["sharedSecret": "new-secret-xyz", "approved": true]
        )
        let client = CLIAPIClient(transport: transport, bearerToken: "")
        try await authManager.performAuth(client: client, profileId: "profile-99")
        let creds = authManager.loadCredentials()
        XCTAssertEqual(creds?.sharedSecret, "new-secret-xyz")
        XCTAssertEqual(creds?.profileId, "profile-99")
    }

    func test_performAuth_callsAuthEndpoint() async throws {
        let transport = MockHTTPTransport(
            status: 200,
            json: ["sharedSecret": "s", "approved": true]
        )
        let client = CLIAPIClient(transport: transport, bearerToken: "")
        try await authManager.performAuth(client: client, profileId: "p")
        XCTAssertEqual(transport.lastRequest?.path, "/cli/auth")
        XCTAssertEqual(transport.lastRequest?.method, "POST")
    }

    func test_performAuth_throws_whenServerReturns403() async throws {
        let transport = MockHTTPTransport(status: 403, json: ["error": "denied"])
        let client = CLIAPIClient(transport: transport, bearerToken: "")
        do {
            try await authManager.performAuth(client: client, profileId: "p")
            XCTFail("Expected throw")
        } catch AuthError.denied {
            // expected
        }
    }

    func test_performAuth_throws_whenNoInstance() async throws {
        let transport = MockHTTPTransport(status: 503, json: ["error": "unavailable"])
        let client = CLIAPIClient(transport: transport, bearerToken: "")
        do {
            try await authManager.performAuth(client: client, profileId: "p")
            XCTFail("Expected throw")
        } catch {
            // any error is acceptable when service unavailable
        }
    }

    // MARK: - events:subscribe scope

    func test_performAuth_requestsEventsSubscribeScope() async throws {
        let transport = MockHTTPTransport(
            status: 200,
            json: ["sharedSecret": "s", "approved": true]
        )
        let client = CLIAPIClient(transport: transport, bearerToken: "")
        try await authManager.performAuth(client: client, profileId: "p")

        let scope = transport.lastRequest?.bodyJSON?["scope"] as? [String: Any]
        let events = scope?["events"] as? [String: Any]
        XCTAssertEqual(events?["subscribe"] as? Bool, true)
    }

    func test_performAuth_savesCredentialsWithEventsAccess() async throws {
        let transport = MockHTTPTransport(
            status: 200,
            json: ["sharedSecret": "s", "approved": true]
        )
        let client = CLIAPIClient(transport: transport, bearerToken: "")
        try await authManager.performAuth(client: client, profileId: "p")

        XCTAssertEqual(authManager.loadCredentials()?.hasEventsAccess, true)
    }

    // MARK: - isFullyAuthorized / re-auth on missing scope

    func test_isFullyAuthorized_returnsFalseWhenNoCredentials() {
        XCTAssertFalse(authManager.isFullyAuthorized)
    }

    func test_isFullyAuthorized_returnsTrueAfterSaveWithEventsAccess() throws {
        try authManager.saveCredentials(profileId: "p1", sharedSecret: "s1", hasEventsAccess: true)
        XCTAssertTrue(authManager.isFullyAuthorized)
    }

    func test_isFullyAuthorized_returnsFalseWhenCachedTokenLacksEventsAccess() throws {
        // Simulates a token that was authorized before events:subscribe was added to the
        // requested scope — isAuthorized (any cached credentials) must NOT be enough on its
        // own, or the companion silently never re-requests the scope it's missing.
        try authManager.saveCredentials(profileId: "p1", sharedSecret: "s1", hasEventsAccess: false)
        XCTAssertTrue(authManager.isAuthorized)
        XCTAssertFalse(authManager.isFullyAuthorized)
    }

    func test_loadCredentials_defaultsHasEventsAccessToFalse_forPreExistingKeychainItemsMissingTheField() throws {
        // Old Keychain items (written before this field existed) only ever contained
        // profileId/sharedSecret — decoding must not crash or treat them as fully scoped.
        let legacyPayload = try JSONEncoder().encode(["profileId": "p1", "sharedSecret": "s1"])
        let query: [CFString: Any] = [
            kSecClass: kSecClassGenericPassword,
            kSecAttrService: testService,
            kSecAttrAccount: "credentials",
            kSecValueData: legacyPayload,
            kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        SecItemAdd(query as CFDictionary, nil)

        let creds = authManager.loadCredentials()
        XCTAssertEqual(creds?.profileId, "p1")
        XCTAssertEqual(creds?.hasEventsAccess, false)
        XCTAssertFalse(authManager.isFullyAuthorized)
    }
}
