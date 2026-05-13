import XCTest
@testable import NoteCove

@MainActor
final class MPCSyncMessageTests: XCTestCase {

    // MARK: - Handshake

    func testHandshakeRoundTrip() throws {
        let msg = MPCSyncMessage.handshake(instanceId: "inst-1", profileId: "prof-1", protocolVersion: 1)
        let encoded = try MPCSyncMessage.encode(msg)
        let decoded = try MPCSyncMessage.decode(encoded)
        XCTAssertEqual(msg, decoded)
    }

    func testHandshakePreservesAllFields() throws {
        let msg = MPCSyncMessage.handshake(instanceId: "long-instance-id-abc", profileId: "prof-xyz-999", protocolVersion: 42)
        let decoded = try MPCSyncMessage.decode(try MPCSyncMessage.encode(msg))
        if case .handshake(let inst, let prof, let ver) = decoded {
            XCTAssertEqual(inst, "long-instance-id-abc")
            XCTAssertEqual(prof, "prof-xyz-999")
            XCTAssertEqual(ver, 42)
        } else {
            XCTFail("Expected handshake")
        }
    }

    // MARK: - Watermarks

    func testWatermarksRoundTrip() throws {
        let watermarks = [
            ActivityWatermark(filename: "p.i.12345.log", lineCount: 42),
            ActivityWatermark(filename: "p.i.67890.log", lineCount: 0)
        ]
        let msg = MPCSyncMessage.watermarks(watermarks)
        let decoded = try MPCSyncMessage.decode(try MPCSyncMessage.encode(msg))
        XCTAssertEqual(msg, decoded)
    }

    func testWatermarksEmpty() throws {
        let msg = MPCSyncMessage.watermarks([])
        let decoded = try MPCSyncMessage.decode(try MPCSyncMessage.encode(msg))
        XCTAssertEqual(msg, decoded)
    }

    // MARK: - Polling Group Items

    func testPollingGroupItemsRoundTrip() throws {
        let items = [
            ItemRef(itemType: "note", itemId: "note-123"),
            ItemRef(itemType: "task", itemId: "task-456"),
            ItemRef(itemType: "folder", itemId: "0")
        ]
        let msg = MPCSyncMessage.pollingGroupItems(items)
        let decoded = try MPCSyncMessage.decode(try MPCSyncMessage.encode(msg))
        XCTAssertEqual(msg, decoded)
    }

    func testPollingGroupItemsAllTypes() throws {
        let items = [
            ItemRef(itemType: "note", itemId: "n1"),
            ItemRef(itemType: "task", itemId: "t1"),
            ItemRef(itemType: "folder", itemId: "0"),
            ItemRef(itemType: "project", itemId: "0"),
            ItemRef(itemType: "virtual-folder", itemId: "0")
        ]
        let msg = MPCSyncMessage.pollingGroupItems(items)
        let decoded = try MPCSyncMessage.decode(try MPCSyncMessage.encode(msg))
        XCTAssertEqual(msg, decoded)
    }

    // MARK: - State Vector Request

    func testStateVectorRequestRoundTrip() throws {
        let svData = Data([0x01, 0x02, 0x03, 0x04, 0xFF, 0x00])
        let requests = [
            StateVectorRequest(itemRef: ItemRef(itemType: "note", itemId: "note-1"), stateVector: svData),
            StateVectorRequest(itemRef: ItemRef(itemType: "folder", itemId: "0"), stateVector: Data())
        ]
        let msg = MPCSyncMessage.stateVectorRequest(requests)
        let decoded = try MPCSyncMessage.decode(try MPCSyncMessage.encode(msg))
        XCTAssertEqual(msg, decoded)
    }

    func testStateVectorRequestEmpty() throws {
        let msg = MPCSyncMessage.stateVectorRequest([])
        let decoded = try MPCSyncMessage.decode(try MPCSyncMessage.encode(msg))
        XCTAssertEqual(msg, decoded)
    }

    // MARK: - CRDT Data

    func testCRDTDataSmallRoundTrip() throws {
        let itemRef = ItemRef(itemType: "note", itemId: "note-abc123")
        let crdtBytes = Data([0xDE, 0xAD, 0xBE, 0xEF, 0x01, 0x02, 0x03])
        let msg = MPCSyncMessage.crdtData(itemRef, crdtBytes)
        let decoded = try MPCSyncMessage.decode(try MPCSyncMessage.encode(msg))
        XCTAssertEqual(msg, decoded)
    }

    func testCRDTDataEmptyPayload() throws {
        let itemRef = ItemRef(itemType: "task", itemId: "task-xyz")
        let msg = MPCSyncMessage.crdtData(itemRef, Data())
        let decoded = try MPCSyncMessage.decode(try MPCSyncMessage.encode(msg))
        XCTAssertEqual(msg, decoded)
    }

    func testCRDTDataLargePayload() throws {
        let itemRef = ItemRef(itemType: "note", itemId: "note-large")
        let largeData = Data(repeating: 0xAB, count: 100_000)
        let msg = MPCSyncMessage.crdtData(itemRef, largeData)
        let decoded = try MPCSyncMessage.decode(try MPCSyncMessage.encode(msg))
        XCTAssertEqual(msg, decoded)
    }

    func testCRDTDataBinaryIntegrity() throws {
        let itemRef = ItemRef(itemType: "folder", itemId: "0")
        // Data with all byte values to verify no corruption
        let allBytes = Data(0...255)
        let msg = MPCSyncMessage.crdtData(itemRef, allBytes)
        let encoded = try MPCSyncMessage.encode(msg)
        let decoded = try MPCSyncMessage.decode(encoded)
        if case .crdtData(let ref, let data) = decoded {
            XCTAssertEqual(ref, itemRef)
            XCTAssertEqual(data, allBytes)
        } else {
            XCTFail("Expected crdtData")
        }
    }

    // MARK: - Deletion Data

    func testDeletionDataRoundTrip() throws {
        let entries = [
            MPCDeletionEntry(itemType: "note", itemId: "note-del-1", profileId: "prof-1", instanceId: "inst-1",
                             timestamp: 1234567890, vectorClock: ["inst-1": VectorClockEntry(sequence: 5, offset: 1024, file: "f.log")]),
            MPCDeletionEntry(itemType: "task", itemId: "task-del-2", profileId: "prof-1", instanceId: "inst-2",
                             timestamp: 9876543210, vectorClock: [:])
        ]
        let msg = MPCSyncMessage.deletionData(entries)
        let decoded = try MPCSyncMessage.decode(try MPCSyncMessage.encode(msg))
        XCTAssertEqual(msg, decoded)
    }

    func testDeletionDataEmpty() throws {
        let msg = MPCSyncMessage.deletionData([])
        let decoded = try MPCSyncMessage.decode(try MPCSyncMessage.encode(msg))
        XCTAssertEqual(msg, decoded)
    }

    // MARK: - Sync Complete

    func testSyncCompleteRoundTrip() throws {
        let msg = MPCSyncMessage.syncComplete
        let decoded = try MPCSyncMessage.decode(try MPCSyncMessage.encode(msg))
        XCTAssertEqual(msg, decoded)
    }

    func testSyncCompleteIsMinimalSize() throws {
        let encoded = try MPCSyncMessage.encode(MPCSyncMessage.syncComplete)
        XCTAssertEqual(encoded.count, 1, "syncComplete should encode to a single byte")
    }

    // MARK: - Error Cases

    func testUnknownTagThrows() throws {
        let data = Data([0xFF, 0x7B, 0x7D]) // Unknown tag + "{}"
        XCTAssertThrowsError(try MPCSyncMessage.decode(data)) { error in
            if case MPCSyncMessage.CodecError.unknownTag(let tag) = error {
                XCTAssertEqual(tag, 0xFF)
            } else {
                XCTFail("Expected unknownTag error, got \(error)")
            }
        }
    }

    func testEmptyDataThrows() throws {
        XCTAssertThrowsError(try MPCSyncMessage.decode(Data())) { error in
            if case MPCSyncMessage.CodecError.emptyData = error {} else {
                XCTFail("Expected emptyData error, got \(error)")
            }
        }
    }

    func testCRDTDataTruncatedHeaderLengthThrows() throws {
        // Tag 0x05 + only 2 bytes (need 4 for length)
        let data = Data([0x05, 0x00, 0x01])
        XCTAssertThrowsError(try MPCSyncMessage.decode(data))
    }

    func testCRDTDataTruncatedHeaderJSONThrows() throws {
        // Tag + 4-byte length claiming 100 bytes, but only 10 bytes follow
        var data = Data([0x05])
        let len: UInt32 = 100
        withUnsafeBytes(of: len.bigEndian) { data.append(contentsOf: $0) }
        data.append(contentsOf: Array(repeating: 0x41, count: 10)) // 10 bytes only
        XCTAssertThrowsError(try MPCSyncMessage.decode(data))
    }

    // MARK: - Tag uniqueness

    func testAllTagsAreDistinct() throws {
        let messages: [MPCSyncMessage] = [
            .handshake(instanceId: "i", profileId: "p", protocolVersion: 1),
            .watermarks([]),
            .pollingGroupItems([]),
            .stateVectorRequest([]),
            .crdtData(ItemRef(itemType: "note", itemId: "n"), Data()),
            .deletionData([]),
            .syncComplete
        ]
        let tags = try messages.map { try MPCSyncMessage.encode($0).first! }
        let uniqueTags = Set(tags)
        XCTAssertEqual(uniqueTags.count, messages.count, "Each message type must have a unique tag byte")
    }
}
