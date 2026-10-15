import XCTest
@testable import NoteCove

final class CryptoPrimitivesTests: XCTestCase {
    func testAesGcmMatchesSharedVectors() throws {
        let vectors = try CryptoVectors.load().aesGcm
        XCTAssertFalse(vectors.isEmpty)
        for v in vectors {
            let sealed = try SDCrypto.aesGcmSeal(
                key: Data(hex: v.key), nonce: Data(hex: v.nonce),
                plaintext: Data(hex: v.plaintext), aad: Data(hex: v.aad))
            XCTAssertEqual(sealed.hex, v.sealed, v.name)
            let opened = try SDCrypto.aesGcmOpen(
                key: Data(hex: v.key), nonce: Data(hex: v.nonce),
                sealed: Data(hex: v.sealed), aad: Data(hex: v.aad))
            XCTAssertEqual(opened.hex, v.plaintext, v.name)
        }
    }

    func testAesGcmRejectsTamperAndWrongKey() throws {
        let v = try XCTUnwrap(CryptoVectors.load().aesGcm.first)
        var tampered = Data(hex: v.sealed)
        tampered[0] ^= 1
        XCTAssertThrowsError(try SDCrypto.aesGcmOpen(
            key: Data(hex: v.key), nonce: Data(hex: v.nonce), sealed: tampered, aad: Data(hex: v.aad)))
        XCTAssertThrowsError(try SDCrypto.aesGcmOpen(
            key: Data(repeating: 1, count: 32), nonce: Data(hex: v.nonce),
            sealed: Data(hex: v.sealed), aad: Data(hex: v.aad)))
        XCTAssertThrowsError(try SDCrypto.aesGcmOpen(
            key: Data(hex: v.key), nonce: Data(hex: v.nonce),
            sealed: Data(hex: v.sealed), aad: Data([9])))
    }

    func testHkdfMatchesSharedVectors() throws {
        let vectors = try CryptoVectors.load().hkdfSha256
        XCTAssertFalse(vectors.isEmpty)
        for v in vectors {
            let okm = SDCrypto.hkdfSha256(
                ikm: Data(hex: v.ikm), salt: Data(hex: v.salt), info: Data(hex: v.info), length: v.length)
            XCTAssertEqual(okm.hex, v.okm, v.name)
        }
    }

    func testRandomBytesAreDistinct() {
        XCTAssertEqual(SDCrypto.randomBytes(12).count, 12)
        XCTAssertNotEqual(SDCrypto.randomBytes(32), SDCrypto.randomBytes(32))
    }

    func testArgon2idMatchesSharedVectors() async throws {
        let vectors = try CryptoVectors.load().argon2id
        XCTAssertFalse(vectors.isEmpty)
        for v in vectors {
            let hash = try await SDCrypto.argon2id(
                password: Data(v.password.utf8), salt: Data(hex: v.salt),
                memoryKiB: v.memoryKiB, iterations: v.iterations,
                parallelism: v.parallelism, length: v.length)
            XCTAssertEqual(hash.hex, v.hash, v.name)
        }
    }
}

final class Argon2CostTests: XCTestCase {
    /// Production cost (64 MiB, t=3, p=1) must complete off the main actor and not block it.
    func testProductionCostRunsOffMainActor() async throws {
        let start = Date()
        let hash = try await SDCrypto.argon2id(
            password: Data("passphrase".utf8), salt: SDCrypto.randomBytes(16),
            memoryKiB: 64 * 1024, iterations: 3, parallelism: 1, length: 32)
        let elapsed = Date().timeIntervalSince(start)
        XCTAssertEqual(hash.count, 32)
        print("[Argon2Cost] production params took \(String(format: "%.3f", elapsed))s on this host")
        XCTAssertLessThan(elapsed, 30)
    }

    func testRejectsShortSalt() async {
        do {
            _ = try await SDCrypto.argon2id(
                password: Data("p".utf8), salt: Data(count: 4),
                memoryKiB: 64, iterations: 1, parallelism: 1, length: 32)
            XCTFail("expected invalid input")
        } catch {
            XCTAssertEqual(error as? SDCryptoError, .invalidInput("salt must be at least 8 bytes"))
        }
    }
}
