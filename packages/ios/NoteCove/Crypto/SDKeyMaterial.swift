import Foundation

/// Key material for one encrypted storage directory: `{SD}/keys/KEYINFO` and `{SD}/keys/{slotId}.slot`.
///
/// Port of `packages/shared/src/crypto/sd-key-material.ts`; the on-disk format is shared with desktop
/// and the CLI (ADR security/encryption-at-rest.md). Every file is written once; the only mutation is
/// whole-file deletion of a slot. A slot wraps the SD content key under a key-encryption key:
///   - passphrase slot: KEK = Argon2id(NFC passphrase, salt, params stored in the slot)
///   - recovery slot:   KEK = HKDF-SHA256(recoveryKeyBytes, salt, "notecove-recovery-kek")
/// The wrap is AES-256-GCM with AAD "notecove-slot-v1|keyId|slotId|kind".
///
/// Operates on the raw filesystem on purpose: key files are in the plaintext allowlist and must be
/// readable before any encryption layer exists. iOS creates SDs and changes passphrases; removing
/// slots and regenerating the recovery key stay on desktop/CLI.
enum SDKeyError: Error, Equatable {
    case alreadyInitialised
    case notInitialised
    case recoverySlotProtected
    case invalidContentKey
}

enum SDSlotKind: String {
    case passphrase
    case recovery
}

struct SDSlotSummary: Equatable {
    let slotId: String
    let kind: SDSlotKind
    let createdAt: Int
}

struct SDArgon2Params: Equatable {
    let memoryKiB: Int
    let iterations: Int
    let parallelism: Int

    /// Same defaults as the desktop (`DEFAULT_ARGON2_PARAMS`)
    static let `default` = SDArgon2Params(memoryKiB: 64 * 1024, iterations: 3, parallelism: 1)
}

enum SDUnlockSecret {
    case passphrase(String)
    case recoveryKey(String)
}

enum SDNotSyncedReason: Equatable {
    case noKeyInfo
    case noSlots
}

/// Reported before each (slow) key derivation so the UI can show a spinner. Delivered off the main thread.
enum SDUnlockProgress: Equatable {
    case derivingKey(slot: Int, of: Int)
}

enum SDUnlockResult: Equatable {
    case unlocked(contentKey: Data, keyId: String, slotId: String)
    /// The calling task was cancelled; no (further) key derivation was started
    case cancelled
    /// Retryable: the key files have not (all) arrived through sync yet
    case notSynced(SDNotSyncedReason)
    case wrongSecret
}

struct SDCreatedKeyMaterial {
    let contentKey: Data
    let keyId: String
    /// Shown to the user exactly once; never stored
    let recoveryKey: String
}

final class SDKeyMaterial {
    private let sdURL: URL
    private let argon2: SDArgon2Params
    private let fm = FileManager.default

    // Bounds on KDF parameters read from a slot, so a hostile or corrupt slot cannot burn memory or time
    private static let maxMemoryKiB = 1024 * 1024
    private static let maxIterations = 16
    private static let maxParallelism = 16
    private static let saltBytes = 16
    private static let keyIdBytes = 16
    private static let recoveryKeyBytes = 32
    private static let recoveryKekInfo = Data("notecove-recovery-kek".utf8)
    private static let slotSuffix = ".slot"
    private static let crockford = Array("0123456789abcdefghjkmnpqrstvwxyz")

    init(sdURL: URL, argon2: SDArgon2Params = .default) {
        self.sdURL = sdURL
        self.argon2 = argon2
    }

    private var keysDir: URL { sdURL.appendingPathComponent("keys", isDirectory: true) }
    private var keyInfoURL: URL { keysDir.appendingPathComponent("KEYINFO") }
    private func slotURL(_ slotId: String) -> URL { keysDir.appendingPathComponent(slotId + Self.slotSuffix) }

    // MARK: Reading

    /// The SD's keyId, or nil if KEYINFO has not arrived (or is unreadable).
    func readKeyId() -> String? {
        guard let data = try? Data(contentsOf: keyInfoURL),
              let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              json["version"] as? Int == 1,
              let keyId = json["keyId"] as? String,
              Base32IdGenerator.isValidBase32Id(keyId) else { return nil }
        return keyId
    }

    func listSlots() -> [SDSlotSummary] {
        readSlots(keyId: readKeyId()).map { SDSlotSummary(slotId: $0.slotId, kind: $0.kind, createdAt: $0.createdAt) }
    }

    /// Argon2id runs off the calling actor, so this is safe to await from the main actor. Cancellation is
    /// checked before each derivation (a derivation already running cannot be interrupted).
    func unlock(_ secret: SDUnlockSecret, onProgress: (@Sendable (SDUnlockProgress) -> Void)? = nil) async -> SDUnlockResult {
        guard let keyId = readKeyId() else { return .notSynced(.noKeyInfo) }
        let slots = readSlots(keyId: keyId)
        if slots.isEmpty { return .notSynced(.noSlots) }

        let wanted: SDSlotKind
        var recoveryBytes: Data?
        switch secret {
        case .passphrase:
            wanted = .passphrase
        case .recoveryKey(let text):
            wanted = .recovery
            recoveryBytes = Self.parseRecoveryKey(text)
            if recoveryBytes == nil { return .wrongSecret }
        }

        let candidates = slots.filter { $0.kind == wanted }
        for (index, slot) in candidates.enumerated() {
            if Task.isCancelled { return .cancelled }
            onProgress?(.derivingKey(slot: index + 1, of: candidates.count))
            let kek: Data?
            switch secret {
            case .passphrase(let pass):
                kek = await passphraseKek(pass, slot: slot)
            case .recoveryKey:
                kek = recoveryBytes.map { Self.recoveryKek($0, salt: slot.salt) }
            }
            if Task.isCancelled { return .cancelled }
            guard let kek else { continue }
            if let contentKey = try? SDCrypto.aesGcmOpen(
                key: kek, nonce: slot.nonce, sealed: slot.wrapped,
                aad: Self.slotAad(keyId: keyId, slotId: slot.slotId, kind: slot.kind)) {
                return .unlocked(contentKey: contentKey, keyId: keyId, slotId: slot.slotId)
            }
        }
        return .wrongSecret
    }

    // MARK: Writing

    /// Generate a fresh content key and write an initial passphrase slot, recovery slot, then KEYINFO.
    func create(passphrase: String) async throws -> SDCreatedKeyMaterial {
        if fm.fileExists(atPath: keyInfoURL.path) { throw SDKeyError.alreadyInitialised }
        try fm.createDirectory(at: keysDir, withIntermediateDirectories: true)

        let contentKey = SDCrypto.randomBytes(SDCrypto.keyBytes)
        let keyId = Self.base32Encode(SDCrypto.randomBytes(Self.keyIdBytes))
        let recoveryBytes = SDCrypto.randomBytes(Self.recoveryKeyBytes)

        _ = try await writePassphraseSlot(keyId: keyId, contentKey: contentKey, passphrase: passphrase)
        _ = try writeRecoverySlot(keyId: keyId, contentKey: contentKey, recoveryBytes: recoveryBytes)

        let info: [String: Any] = [
            "version": 1, "keyId": keyId, "createdAt": Self.nowMillis(),
            "kdf": "argon2id", "wrap": "aes-256-gcm",
        ]
        try writeOnce(try JSONSerialization.data(withJSONObject: info, options: [.sortedKeys]), to: keyInfoURL)
        return SDCreatedKeyMaterial(
            contentKey: contentKey, keyId: keyId, recoveryKey: Self.formatRecoveryKey(recoveryBytes))
    }

    /// Replace passphrase slot `oldSlotId` (the one the caller unlocked with). The new slot is written
    /// first and only `oldSlotId` is deleted; the recovery slot is never touched. Concurrent changes
    /// on two devices leave two passphrase slots, never zero. Returns the new slotId.
    func changePassphrase(oldSlotId: String, contentKey: Data, newPassphrase: String) async throws -> String {
        guard let keyId = readKeyId() else { throw SDKeyError.notInitialised }
        guard contentKey.count == SDCrypto.keyBytes else { throw SDKeyError.invalidContentKey }
        if readSlots(keyId: keyId).first(where: { $0.slotId == oldSlotId })?.kind == .recovery {
            throw SDKeyError.recoverySlotProtected
        }
        let newSlotId = try await writePassphraseSlot(keyId: keyId, contentKey: contentKey, passphrase: newPassphrase)
        // The old slot may already be gone (another device replaced it): that counts as success.
        // The new slot guarantees at least one passphrase slot remains.
        let old = slotURL(oldSlotId)
        if fm.fileExists(atPath: old.path) { try? fm.removeItem(at: old) }
        return newSlotId
    }

    // MARK: Internals

    private struct ParsedSlot {
        let slotId: String
        let kind: SDSlotKind
        let createdAt: Int
        let salt: Data
        let nonce: Data
        let wrapped: Data
        let params: SDArgon2Params?
    }

    private func readSlots(keyId: String?) -> [ParsedSlot] {
        guard let names = try? fm.contentsOfDirectory(atPath: keysDir.path) else { return [] }
        var out: [ParsedSlot] = []
        for name in names.sorted() where name.hasSuffix(Self.slotSuffix) {
            let slotId = String(name.dropLast(Self.slotSuffix.count))
            guard Base32IdGenerator.isValidBase32Id(slotId),
                  let data = try? Data(contentsOf: slotURL(slotId)),   // partially synced or corrupt: skipped
                  let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
                  let slot = Self.parseSlot(slotId: slotId, json: json),
                  keyId == nil || (json["keyId"] as? String) == keyId else { continue }
            out.append(slot)
        }
        return out
    }

    private static func parseSlot(slotId: String, json: [String: Any]) -> ParsedSlot? {
        guard json["version"] as? Int == 1,
              let kind = (json["kind"] as? String).flatMap(SDSlotKind.init(rawValue:)),
              json["keyId"] is String,
              let createdAt = json["createdAt"] as? Int,
              let nonce = fromHex(json["nonce"], bytes: SDCrypto.nonceBytes),
              let wrapped = fromHex(json["wrapped"]),
              let kdf = json["kdf"] as? [String: Any],
              let salt = fromHex(kdf["salt"]) else { return nil }
        var params: SDArgon2Params?
        switch kind {
        case .passphrase:
            guard kdf["name"] as? String == "argon2id",
                  let mem = kdf["memoryKiB"] as? Int, let iter = kdf["iterations"] as? Int,
                  let par = kdf["parallelism"] as? Int,
                  par >= 1, par <= maxParallelism, iter >= 1, iter <= maxIterations,
                  mem >= 8 * par, mem <= maxMemoryKiB else { return nil }
            params = SDArgon2Params(memoryKiB: mem, iterations: iter, parallelism: par)
        case .recovery:
            guard kdf["name"] as? String == "hkdf-sha256" else { return nil }
        }
        return ParsedSlot(slotId: slotId, kind: kind, createdAt: createdAt, salt: salt,
                          nonce: nonce, wrapped: wrapped, params: params)
    }

    private func passphraseKek(_ passphrase: String, slot: ParsedSlot) async -> Data? {
        guard let p = slot.params else { return nil }
        return try? await SDCrypto.argon2id(
            password: Data(passphrase.precomposedStringWithCanonicalMapping.utf8), salt: slot.salt,
            memoryKiB: p.memoryKiB, iterations: p.iterations, parallelism: p.parallelism, length: SDCrypto.keyBytes)
    }

    private static func recoveryKek(_ recoveryBytes: Data, salt: Data) -> Data {
        SDCrypto.hkdfSha256(ikm: recoveryBytes, salt: salt, info: recoveryKekInfo, length: SDCrypto.keyBytes)
    }

    private func writePassphraseSlot(keyId: String, contentKey: Data, passphrase: String) async throws -> String {
        let salt = SDCrypto.randomBytes(Self.saltBytes)
        let kek = try await SDCrypto.argon2id(
            password: Data(passphrase.precomposedStringWithCanonicalMapping.utf8), salt: salt,
            memoryKiB: argon2.memoryKiB, iterations: argon2.iterations,
            parallelism: argon2.parallelism, length: SDCrypto.keyBytes)
        return try writeSlot(keyId: keyId, contentKey: contentKey, kek: kek, kind: .passphrase, kdf: [
            "name": "argon2id", "salt": Self.hex(salt), "memoryKiB": argon2.memoryKiB,
            "iterations": argon2.iterations, "parallelism": argon2.parallelism,
        ])
    }

    private func writeRecoverySlot(keyId: String, contentKey: Data, recoveryBytes: Data) throws -> String {
        let salt = SDCrypto.randomBytes(Self.saltBytes)
        return try writeSlot(
            keyId: keyId, contentKey: contentKey, kek: Self.recoveryKek(recoveryBytes, salt: salt),
            kind: .recovery, kdf: ["name": "hkdf-sha256", "salt": Self.hex(salt)])
    }

    private func writeSlot(keyId: String, contentKey: Data, kek: Data, kind: SDSlotKind, kdf: [String: Any]) throws -> String {
        let slotId = Base32IdGenerator.generate()
        let nonce = SDCrypto.randomBytes(SDCrypto.nonceBytes)
        let wrapped = try SDCrypto.aesGcmSeal(
            key: kek, nonce: nonce, plaintext: contentKey, aad: Self.slotAad(keyId: keyId, slotId: slotId, kind: kind))
        let file: [String: Any] = [
            "version": 1, "kind": kind.rawValue, "keyId": keyId, "createdAt": Self.nowMillis(),
            "kdf": kdf, "nonce": Self.hex(nonce), "wrapped": Self.hex(wrapped),
        ]
        try fm.createDirectory(at: keysDir, withIntermediateDirectories: true)
        try writeOnce(try JSONSerialization.data(withJSONObject: file, options: [.sortedKeys]), to: slotURL(slotId))
        return slotId
    }

    /// Atomic (temp + rename) and never overwrites: key files are write-once.
    private func writeOnce(_ data: Data, to url: URL) throws {
        let tmp = url.deletingLastPathComponent().appendingPathComponent(".tmp-\(UUID().uuidString)")
        try data.write(to: tmp, options: .atomic)
        defer { try? fm.removeItem(at: tmp) }
        if fm.fileExists(atPath: url.path) { throw SDKeyError.alreadyInitialised }
        try fm.moveItem(at: tmp, to: url)
    }

    private static func slotAad(keyId: String, slotId: String, kind: SDSlotKind) -> Data {
        Data("notecove-slot-v1|\(keyId)|\(slotId)|\(kind.rawValue)".utf8)
    }

    private static func nowMillis() -> Int { Int(Date().timeIntervalSince1970 * 1000) }

    // MARK: Encodings

    private static func hex(_ data: Data) -> String { data.map { String(format: "%02x", $0) }.joined() }

    private static func fromHex(_ any: Any?, bytes: Int? = nil) -> Data? {
        guard let s = any as? String, s.utf8.count % 2 == 0,
              s.utf8.allSatisfy({ ($0 >= 0x30 && $0 <= 0x39) || ($0 >= 0x61 && $0 <= 0x66) }) else { return nil }
        if let bytes, s.utf8.count != bytes * 2 { return nil }
        var out = Data(capacity: s.utf8.count / 2)
        var i = s.startIndex
        while i < s.endIndex {
            let next = s.index(i, offsetBy: 2)
            out.append(UInt8(s[i..<next], radix: 16)!)
            i = next
        }
        return out
    }

    /// Crockford base32 (lowercase); trailing bits are zero-padded.
    static func base32Encode(_ bytes: Data) -> String {
        var out = ""
        var bits = 0
        var value = 0
        for b in bytes {
            value = (value << 8) | Int(b)
            bits += 8
            while bits >= 5 {
                out.append(crockford[(value >> (bits - 5)) & 31])
                bits -= 5
            }
            value &= (1 << bits) - 1
        }
        if bits > 0 { out.append(crockford[(value << (5 - bits)) & 31]) }
        return out
    }

    /// Inverse of `base32Encode` for exactly `byteLength` bytes; nil on invalid characters or short input.
    static func base32Decode(_ s: String, byteLength: Int) -> Data? {
        var out = Data()
        var bits = 0
        var value = 0
        for ch in s {
            guard let idx = crockford.firstIndex(of: ch) else { return nil }
            value = (value << 5) | idx
            bits += 5
            if bits >= 8 {
                if out.count < byteLength { out.append(UInt8((value >> (bits - 8)) & 0xff)) }
                bits -= 8
                value &= (1 << bits) - 1
            }
        }
        return out.count == byteLength ? out : nil
    }

    static func keyIdToBytes(_ keyId: String) -> Data? {
        Base32IdGenerator.isValidBase32Id(keyId) ? base32Decode(keyId, byteLength: keyIdBytes) : nil
    }

    private static func formatRecoveryKey(_ bytes: Data) -> String {
        let chars = Array(base32Encode(bytes).uppercased())
        return stride(from: 0, to: chars.count, by: 4)
            .map { String(chars[$0..<min($0 + 4, chars.count)]) }.joined(separator: "-")
    }

    private static func parseRecoveryKey(_ input: String) -> Data? {
        let normalised = input.lowercased()
            .filter { !$0.isWhitespace && $0 != "-" }
            .map { "il".contains($0) ? "1" : ($0 == "o" ? "0" : String($0)) }.joined()
        return base32Decode(normalised, byteLength: recoveryKeyBytes)
    }
}
