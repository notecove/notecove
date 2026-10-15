import Foundation

/// NCE1: the on-disk format of encrypted storage-directory files.
///
/// Port of `packages/shared/src/crypto/nce1.ts`; the layout and rules are specified in
/// ADR security/encryption-at-rest.md and verified against files written by that implementation.
///
///     header (53 bytes): "NCE1" | version u8 = 1 | keyId (16) | salt (32)
///     frame:             len u32le | nonce (12) | ciphertext (len) | tag (16)
///
/// `len` is the PLAINTEXT length, so logical sizes and offsets come from scanning lengths
/// without decrypting. AAD for every frame is `header || len`. The file key is
/// `HKDF-SHA256(contentKey, salt, "notecove-nce1-file")`. Nonces are random per frame.
enum NCE1Error: Error, Equatable {
    /// Structural problem: bad magic/version, short header, impossible frame length
    case format(String)
    /// A frame failed authentication (wrong key or tampered/corrupt data)
    case auth
}

struct NCE1Header: Equatable {
    let keyId: Data
    let salt: Data
}

struct NCE1FrameInfo: Equatable {
    /// Byte offset of the frame's length field within the file
    let physicalOffset: Int
    /// Offset of the frame's first plaintext byte in the logical stream
    let logicalOffset: Int
    let plaintextLength: Int
}

struct NCE1Scan {
    let header: NCE1Header
    let frames: [NCE1FrameInfo]
    /// Total plaintext bytes in all complete frames
    let logicalSize: Int
    /// Physical length of header plus all complete frames (where a writer may resume)
    let validLength: Int
    /// True if bytes follow the last complete frame
    let torn: Bool
}

enum NCE1TornTail: Equatable {
    case incomplete
    case auth
}

struct NCE1DecodeResult {
    let plaintext: Data
    let logicalSize: Int
    let validLength: Int
    let tornTail: NCE1TornTail?
}

enum NCE1 {
    static let magic = Data([0x4e, 0x43, 0x45, 0x31]) // "NCE1"
    static let version: UInt8 = 1
    static let keyIdBytes = 16
    static let saltBytes = 32
    static let headerBytes = 4 + 1 + keyIdBytes + saltBytes
    static let lengthFieldBytes = 4
    static let frameOverheadBytes = lengthFieldBytes + SDCrypto.nonceBytes + SDCrypto.tagBytes
    static let maxFramePlaintextBytes = 16 * 1024 * 1024
    static let blobFrameBytes = 64 * 1024
    private static let fileKeyInfo = Data("notecove-nce1-file".utf8)

    // MARK: Header

    static func createHeader(keyId: Data) throws -> NCE1Header {
        guard keyId.count == keyIdBytes else { throw NCE1Error.format("keyId must be \(keyIdBytes) bytes") }
        return NCE1Header(keyId: Data(keyId), salt: SDCrypto.randomBytes(saltBytes))
    }

    static func encodeHeader(_ header: NCE1Header) -> Data {
        var out = magic
        out.append(version)
        out.append(header.keyId)
        out.append(header.salt)
        return out
    }

    static func decodeHeader(_ file: Data) throws -> NCE1Header {
        let file = Data(file)
        guard file.count >= headerBytes else { throw NCE1Error.format("NCE1 header is incomplete") }
        guard file.prefix(4) == magic else { throw NCE1Error.format("Not an NCE1 file") }
        guard file[4] == version else { throw NCE1Error.format("Unsupported NCE1 version \(file[4])") }
        return NCE1Header(
            keyId: file.subdata(in: 5..<5 + keyIdBytes),
            salt: file.subdata(in: 5 + keyIdBytes..<headerBytes))
    }

    static func deriveFileKey(contentKey: Data, header: NCE1Header) -> Data {
        SDCrypto.hkdfSha256(ikm: contentKey, salt: header.salt, info: fileKeyInfo, length: SDCrypto.keyBytes)
    }

    // MARK: Encoding

    private static func u32le(_ n: Int) -> Data {
        var v = UInt32(n).littleEndian
        return withUnsafeBytes(of: &v) { Data($0) }
    }

    private static func readU32le(_ data: Data, at offset: Int) -> Int {
        Int(UInt32(data[offset]) | UInt32(data[offset + 1]) << 8
            | UInt32(data[offset + 2]) << 16 | UInt32(data[offset + 3]) << 24)
    }

    /// Encode one frame. The result is appended to the file as-is.
    static func encodeFrame(fileKey: Data, header: NCE1Header, plaintext: Data) throws -> Data {
        guard plaintext.count <= maxFramePlaintextBytes else {
            throw NCE1Error.format("Frame plaintext of \(plaintext.count) bytes exceeds \(maxFramePlaintextBytes)")
        }
        let length = u32le(plaintext.count)
        let nonce = SDCrypto.randomBytes(SDCrypto.nonceBytes)
        let sealed = try SDCrypto.aesGcmSeal(
            key: fileKey, nonce: nonce, plaintext: plaintext, aad: encodeHeader(header) + length)
        return length + nonce + sealed
    }

    /// Encode a whole blob body (no header) as 64 KiB frames. Empty input gives no frames.
    static func encodeBlob(fileKey: Data, header: NCE1Header, plaintext: Data) throws -> Data {
        let plaintext = Data(plaintext)
        var out = Data()
        var pos = 0
        while pos < plaintext.count {
            let end = min(pos + blobFrameBytes, plaintext.count)
            out.append(try encodeFrame(fileKey: fileKey, header: header, plaintext: plaintext.subdata(in: pos..<end)))
            pos = end
        }
        return out
    }

    // MARK: Decoding

    /// Walk frame lengths without decrypting.
    static func scanFrames(_ file: Data) throws -> NCE1Scan {
        let file = Data(file)
        let header = try decodeHeader(file)
        var frames: [NCE1FrameInfo] = []
        var pos = headerBytes
        var logical = 0
        var torn = false

        while pos < file.count {
            if file.count - pos < lengthFieldBytes { torn = true; break }
            let plaintextLength = readU32le(file, at: pos)
            if plaintextLength > maxFramePlaintextBytes {
                throw NCE1Error.format("Impossible frame length \(plaintextLength) at offset \(pos)")
            }
            let frameBytes = plaintextLength + frameOverheadBytes
            if file.count - pos < frameBytes { torn = true; break }
            frames.append(NCE1FrameInfo(physicalOffset: pos, logicalOffset: logical, plaintextLength: plaintextLength))
            logical += plaintextLength
            pos += frameBytes
        }
        return NCE1Scan(header: header, frames: frames, logicalSize: logical, validLength: pos, torn: torn)
    }

    private static func openFrame(fileKey: Data, file: Data, headerBytes headerData: Data, frame: NCE1FrameInfo) throws -> Data {
        let start = frame.physicalOffset
        let length = file.subdata(in: start..<start + lengthFieldBytes)
        let nonce = file.subdata(in: start + lengthFieldBytes..<start + lengthFieldBytes + SDCrypto.nonceBytes)
        let sealed = file.subdata(
            in: start + lengthFieldBytes + SDCrypto.nonceBytes..<start + frame.plaintextLength + frameOverheadBytes)
        do {
            return try SDCrypto.aesGcmOpen(key: fileKey, nonce: nonce, sealed: sealed, aad: headerData + length)
        } catch SDCryptoError.authenticationFailed {
            throw NCE1Error.auth
        }
    }

    /// Decrypt one frame (as located by `scanFrames`).
    static func decryptFrame(fileKey: Data, file: Data, frame: NCE1FrameInfo) throws -> Data {
        let file = Data(file)
        return try openFrame(fileKey: fileKey, file: file, headerBytes: file.prefix(headerBytes), frame: frame)
    }

    /// Decrypt every complete frame. An incomplete final frame is dropped and reported. A complete
    /// final frame that fails authentication is an error unless `tolerateFinalFrameAuthFailure`
    /// is set, which is only safe once the key is known to be right (an earlier frame, or a
    /// previous open, authenticated).
    static func decodeFile(
        fileKey: Data, file: Data, tolerateFinalFrameAuthFailure: Bool = false
    ) throws -> NCE1DecodeResult {
        let file = Data(file)
        let scan = try scanFrames(file)
        let headerData = file.prefix(headerBytes)
        var plaintext = Data()
        var validLength = scan.validLength
        var logicalSize = scan.logicalSize
        var tornTail: NCE1TornTail? = scan.torn ? .incomplete : nil

        for (i, frame) in scan.frames.enumerated() {
            do {
                plaintext.append(try openFrame(fileKey: fileKey, file: file, headerBytes: headerData, frame: frame))
            } catch NCE1Error.auth {
                let isFinal = i == scan.frames.count - 1 && !scan.torn
                guard isFinal && tolerateFinalFrameAuthFailure else { throw NCE1Error.auth }
                validLength = frame.physicalOffset
                logicalSize = frame.logicalOffset
                tornTail = .auth
                break
            }
        }
        return NCE1DecodeResult(plaintext: plaintext, logicalSize: logicalSize, validLength: validLength, tornTail: tornTail)
    }

    /// Decrypt only the frames overlapping logical range [start, end), clamped to the logical size.
    static func readLogicalRange(fileKey: Data, file: Data, start: Int, end: Int) throws -> Data {
        let file = Data(file)
        let scan = try scanFrames(file)
        let from = max(0, start)
        let to = min(end, scan.logicalSize)
        guard to > from else { return Data() }

        let headerData = file.prefix(headerBytes)
        var out = Data()
        for frame in scan.frames {
            let frameEnd = frame.logicalOffset + frame.plaintextLength
            if frameEnd <= from { continue }
            if frame.logicalOffset >= to { break }
            let plain = try openFrame(fileKey: fileKey, file: file, headerBytes: headerData, frame: frame)
            let lo = max(from, frame.logicalOffset) - frame.logicalOffset
            let hi = min(to, frameEnd) - frame.logicalOffset
            out.append(plain.subdata(in: lo..<hi))
        }
        return out
    }
}
