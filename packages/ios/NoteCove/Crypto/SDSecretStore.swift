import Foundation
import Security

/// Where small device-local secrets (remembered SD keys) live. The real implementation is the Keychain.
protocol SDSecretStore: Sendable {
    func save(_ data: Data, account: String) throws
    func load(account: String) throws -> Data?
    func delete(account: String)
    /// Remove every item this store holds
    func deleteAll()
}

enum SDSecretStoreError: Error, Equatable {
    case keychain(OSStatus)
}

/// Generic-password Keychain items, readable after the first unlock since boot (so background sync
/// can run while the phone is locked) and never migrated to another device or backup.
struct KeychainSecretStore: SDSecretStore {
    let service: String

    init(service: String = "notecove.sd-keys") { self.service = service }

    private func query(_ account: String) -> [CFString: Any] {
        [kSecClass: kSecClassGenericPassword, kSecAttrService: service, kSecAttrAccount: account]
    }

    func save(_ data: Data, account: String) throws {
        // Update in place first: deleting before adding would lose the old item if the add failed
        let update: [CFString: Any] = [
            kSecValueData: data,
            kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        var status = SecItemUpdate(query(account) as CFDictionary, update as CFDictionary)
        if status == errSecItemNotFound {
            var add = query(account)
            add.merge(update) { _, new in new }
            status = SecItemAdd(add as CFDictionary, nil)
        }
        guard status == errSecSuccess else { throw SDSecretStoreError.keychain(status) }
    }

    func load(account: String) throws -> Data? {
        var q = query(account)
        q[kSecReturnData] = true
        q[kSecMatchLimit] = kSecMatchLimitOne
        var result: AnyObject?
        let status = SecItemCopyMatching(q as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = result as? Data else { throw SDSecretStoreError.keychain(status) }
        return data
    }

    func delete(account: String) {
        SecItemDelete(query(account) as CFDictionary)
    }

    func deleteAll() {
        SecItemDelete([kSecClass: kSecClassGenericPassword, kSecAttrService: service] as CFDictionary)
    }

    /// When the item was first added (for tests)
    func creationDate(account: String) -> Date? {
        var q = query(account)
        q[kSecReturnAttributes] = true
        q[kSecMatchLimit] = kSecMatchLimitOne
        var result: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &result) == errSecSuccess,
              let attrs = result as? [String: Any] else { return nil }
        return attrs[kSecAttrCreationDate as String] as? Date
    }

    /// The item's `kSecAttrAccessible` value (for tests)
    func accessibility(account: String) -> String? {
        var q = query(account)
        q[kSecReturnAttributes] = true
        q[kSecMatchLimit] = kSecMatchLimitOne
        var result: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &result) == errSecSuccess,
              let attrs = result as? [String: Any] else { return nil }
        return attrs[kSecAttrAccessible as String] as? String
    }
}
