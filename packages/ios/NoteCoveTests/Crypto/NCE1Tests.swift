import XCTest
@testable import NoteCove

final class NCE1Tests: XCTestCase {
    private func fixtureFileKey(_ file: Data) throws -> Data {
        let m = try EncryptedFixtures.manifest()
        let header = try NCE1.decodeHeader(file)
        XCTAssertEqual(header.keyId.count, 16)
        return NCE1.deriveFileKey(contentKey: Data(hex: m.contentKey), header: header)
    }

    // MARK: Files written by the TypeScript implementation

    func testDecodesDesktopWrittenLogWithEmptyFrame() throws {
        let m = try EncryptedFixtures.manifest()
        let file = try EncryptedFixtures.nce1("log-multi-frame.nce")
        let result = try NCE1.decodeFile(fileKey: fixtureFileKey(file), file: file)
        let expected = try XCTUnwrap(m.nce1["log-multi-frame.nce"])
        XCTAssertEqual(result.plaintext.hex, expected.plaintextHex)
        XCTAssertEqual(result.logicalSize, expected.logicalSize)
        XCTAssertNil(result.tornTail)
        XCTAssertEqual(result.validLength, file.count)
    }

    func testScanReportsLogicalOffsetsWithoutDecrypting() throws {
        let m = try EncryptedFixtures.manifest()
        let file = try EncryptedFixtures.nce1("blob-three-frames.nce")
        let scan = try NCE1.scanFrames(file)
        XCTAssertEqual(scan.frames.map(\.plaintextLength), m.nce1["blob-three-frames.nce"]?.frameLengths)
        XCTAssertEqual(scan.frames.map(\.logicalOffset), [0, 65536, 131072])
        XCTAssertEqual(scan.logicalSize, m.nce1["blob-three-frames.nce"]?.logicalSize)
        XCTAssertFalse(scan.torn)
        XCTAssertEqual(scan.header.keyId.count, 16)
    }

    func testRangedReadAcrossFrameBoundary() throws {
        let file = try EncryptedFixtures.nce1("blob-three-frames.nce")
        let key = try fixtureFileKey(file)
        let all = try NCE1.decodeFile(fileKey: key, file: file).plaintext
        let slice = try NCE1.readLogicalRange(fileKey: key, file: file, start: 65530, end: 65545)
        XCTAssertEqual(slice, all.subdata(in: 65530..<65545))
        // clamps to the logical size and handles empty ranges
        let tail = try NCE1.readLogicalRange(fileKey: key, file: file, start: all.count - 3, end: all.count + 100)
        XCTAssertEqual(tail, all.suffix(3))
        XCTAssertEqual(try NCE1.readLogicalRange(fileKey: key, file: file, start: 10, end: 10), Data())
    }

    func testRangedReadDecryptsOnlyOverlappingFrames() throws {
        let file = try EncryptedFixtures.nce1("blob-three-frames.nce")
        let key = try fixtureFileKey(file)
        // Corrupt the tag of the LAST frame; a range inside frame 0 must still succeed
        var corrupted = file
        corrupted[corrupted.count - 1] ^= 0xff
        XCTAssertNoThrow(try NCE1.readLogicalRange(fileKey: key, file: corrupted, start: 0, end: 100))
        XCTAssertThrowsError(try NCE1.readLogicalRange(fileKey: key, file: corrupted, start: 131072, end: 131100)) {
            XCTAssertEqual($0 as? NCE1Error, .auth)
        }
    }

    func testHeaderOnlyFileIsEmpty() throws {
        let file = try EncryptedFixtures.nce1("empty-header-only.nce")
        let result = try NCE1.decodeFile(fileKey: fixtureFileKey(file), file: file)
        XCTAssertEqual(result.plaintext, Data())
        XCTAssertEqual(result.logicalSize, 0)
    }

    // MARK: Torn tails

    func testIncompleteFinalFrameIsDroppedAndReported() throws {
        let m = try EncryptedFixtures.manifest()
        let file = try EncryptedFixtures.nce1("torn-incomplete.nce")
        let result = try NCE1.decodeFile(fileKey: fixtureFileKey(file), file: file)
        XCTAssertEqual(result.tornTail, .incomplete)
        XCTAssertEqual(result.logicalSize, m.nce1["torn-incomplete.nce"]?.logicalSize)
        XCTAssertLessThan(result.validLength, file.count)
    }

    func testCompleteFinalFrameWithBadTagIsAnErrorByDefault() throws {
        let file = try EncryptedFixtures.nce1("torn-auth.nce")
        XCTAssertThrowsError(try NCE1.decodeFile(fileKey: fixtureFileKey(file), file: file)) {
            XCTAssertEqual($0 as? NCE1Error, .auth)
        }
    }

    func testBadFinalTagIsATornTailOnlyOnceKeyIsVerified() throws {
        let m = try EncryptedFixtures.manifest()
        let file = try EncryptedFixtures.nce1("torn-auth.nce")
        let result = try NCE1.decodeFile(
            fileKey: fixtureFileKey(file), file: file, tolerateFinalFrameAuthFailure: true)
        XCTAssertEqual(result.tornTail, .auth)
        XCTAssertEqual(result.logicalSize, m.nce1["torn-auth.nce"]?.logicalSize)
    }

    func testBadTagInNonFinalFrameIsAlwaysAnError() throws {
        var file = try EncryptedFixtures.nce1("log-multi-frame.nce")
        let key = try fixtureFileKey(file)
        file[NCE1.headerBytes + 4 + 12 + 2] ^= 0xff // inside the first frame's ciphertext
        XCTAssertThrowsError(try NCE1.decodeFile(
            fileKey: key, file: file, tolerateFinalFrameAuthFailure: true)) {
            XCTAssertEqual($0 as? NCE1Error, .auth)
        }
    }

    func testOversizedFrameLengthIsAFormatErrorNotATornTail() throws {
        var file = try EncryptedFixtures.nce1("log-multi-frame.nce")
        // 0x01000001 = 16 MiB + 1
        file.replaceSubrange(NCE1.headerBytes..<NCE1.headerBytes + 4, with: [0x01, 0x00, 0x00, 0x01])
        XCTAssertThrowsError(try NCE1.scanFrames(file)) {
            guard case .format = $0 as? NCE1Error else { return XCTFail("expected format error") }
        }
    }

    func testRejectsBadMagicVersionAndShortHeader() throws {
        var file = try EncryptedFixtures.nce1("empty-header-only.nce")
        XCTAssertThrowsError(try NCE1.decodeHeader(file.prefix(20)))
        var badMagic = file
        badMagic[0] = 0
        XCTAssertThrowsError(try NCE1.decodeHeader(badMagic))
        file[4] = 2
        XCTAssertThrowsError(try NCE1.decodeHeader(file))
    }

    // MARK: Round trip and format policy

    func testRoundTripAndKeyIdBinding() throws {
        let contentKey = SDCrypto.randomBytes(32)
        let keyId = SDCrypto.randomBytes(16)
        let header = try NCE1.createHeader(keyId: keyId)
        let fileKey = NCE1.deriveFileKey(contentKey: contentKey, header: header)
        var file = NCE1.encodeHeader(header)
        file.append(try NCE1.encodeFrame(fileKey: fileKey, header: header, plaintext: Data("hello".utf8)))
        file.append(try NCE1.encodeFrame(fileKey: fileKey, header: header, plaintext: Data(" world".utf8)))
        let result = try NCE1.decodeFile(fileKey: fileKey, file: file)
        XCTAssertEqual(String(data: result.plaintext, encoding: .utf8), "hello world")
        XCTAssertEqual(try NCE1.decodeHeader(file).keyId, keyId)

        // Header is authenticated (AAD): changing the keyId bytes breaks every frame
        var relabelled = file
        relabelled[5] ^= 1
        XCTAssertThrowsError(try NCE1.decodeFile(fileKey: fileKey, file: relabelled))
    }

    func testSealingTheSamePlaintextTwiceDiffers() throws {
        let contentKey = SDCrypto.randomBytes(32)
        let headerA = try NCE1.createHeader(keyId: SDCrypto.randomBytes(16))
        let headerB = try NCE1.createHeader(keyId: headerA.keyId)
        XCTAssertNotEqual(headerA.salt, headerB.salt)
        let keyA = NCE1.deriveFileKey(contentKey: contentKey, header: headerA)
        XCTAssertNotEqual(keyA, NCE1.deriveFileKey(contentKey: contentKey, header: headerB))
        let f1 = try NCE1.encodeFrame(fileKey: keyA, header: headerA, plaintext: Data("same".utf8))
        let f2 = try NCE1.encodeFrame(fileKey: keyA, header: headerA, plaintext: Data("same".utf8))
        XCTAssertNotEqual(f1, f2)
    }

    func testNoNonceRepeatsAcrossManyFrames() throws {
        let header = try NCE1.createHeader(keyId: SDCrypto.randomBytes(16))
        let fileKey = NCE1.deriveFileKey(contentKey: SDCrypto.randomBytes(32), header: header)
        var nonces = Set<Data>()
        for _ in 0..<2000 {
            let frame = try NCE1.encodeFrame(fileKey: fileKey, header: header, plaintext: Data("x".utf8))
            nonces.insert(frame.subdata(in: 4..<16))
        }
        XCTAssertEqual(nonces.count, 2000)
    }

    func testBlobsUseSixtyFourKiBFrames() throws {
        let header = try NCE1.createHeader(keyId: SDCrypto.randomBytes(16))
        let fileKey = NCE1.deriveFileKey(contentKey: SDCrypto.randomBytes(32), header: header)
        let plain = Data(repeating: 7, count: 65536 * 2 + 10)
        var file = NCE1.encodeHeader(header)
        file.append(try NCE1.encodeBlob(fileKey: fileKey, header: header, plaintext: plain))
        XCTAssertEqual(try NCE1.scanFrames(file).frames.map(\.plaintextLength), [65536, 65536, 10])
        XCTAssertEqual(try NCE1.decodeFile(fileKey: fileKey, file: file).plaintext, plain)
        XCTAssertEqual(try NCE1.encodeBlob(fileKey: fileKey, header: header, plaintext: Data()), Data())
    }

    func testRejectsFramesOverTheLimit() throws {
        let header = try NCE1.createHeader(keyId: SDCrypto.randomBytes(16))
        let fileKey = NCE1.deriveFileKey(contentKey: SDCrypto.randomBytes(32), header: header)
        let tooBig = Data(count: NCE1.maxFramePlaintextBytes + 1)
        XCTAssertThrowsError(try NCE1.encodeFrame(fileKey: fileKey, header: header, plaintext: tooBig))
    }
}
