import Foundation
import XCTest

/// Loads the cross-platform known-answer vectors that `packages/shared` also tests against, so
/// the Swift crypto is proven to produce the same bytes as the TypeScript/Node implementation.
enum CryptoVectors {
    struct AesGcm: Decodable {
        let name: String
        let key: String
        let nonce: String
        let aad: String
        let plaintext: String
        let sealed: String
    }

    struct Hkdf: Decodable {
        let name: String
        let ikm: String
        let salt: String
        let info: String
        let length: Int
        let okm: String
    }

    struct Argon2: Decodable {
        let name: String
        let password: String
        let salt: String
        let memoryKiB: Int
        let iterations: Int
        let parallelism: Int
        let length: Int
        let hash: String
    }

    struct File: Decodable {
        let aesGcm: [AesGcm]
        let hkdfSha256: [Hkdf]
        let argon2id: [Argon2]
    }

    /// The vectors live in the shared package; locate them relative to this source file.
    static func load(file: StaticString = #filePath) throws -> File {
        let url = URL(fileURLWithPath: "\(file)")
            .deletingLastPathComponent() // Crypto
            .deletingLastPathComponent() // NoteCoveTests
            .deletingLastPathComponent() // ios
            .deletingLastPathComponent() // packages
            .appendingPathComponent("shared/src/crypto/__tests__/vectors/crypto-vectors.json")
        return try JSONDecoder().decode(File.self, from: Data(contentsOf: url))
    }
}

extension Data {
    init(hex: String) {
        self.init()
        var index = hex.startIndex
        while index < hex.endIndex {
            let next = hex.index(index, offsetBy: 2)
            append(UInt8(hex[index..<next], radix: 16)!)
            index = next
        }
    }

    var hex: String { map { String(format: "%02x", $0) }.joined() }
}
