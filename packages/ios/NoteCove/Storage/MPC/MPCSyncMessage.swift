import Foundation

// MARK: - Supporting Types

struct ActivityWatermark: Codable, Equatable {
    let filename: String
    let lineCount: Int
}

struct ItemRef: Codable, Equatable, Hashable {
    let itemType: String
    let itemId: String
}

struct StateVectorRequest: Codable, Equatable {
    let itemRef: ItemRef
    let stateVector: Data
}

struct MPCDeletionEntry: Codable, Equatable {
    let itemType: String
    let itemId: String
    let profileId: String
    let instanceId: String
    let timestamp: Int64
    let vectorClock: [String: VectorClockEntry]
}

// MARK: - Wire Message

enum MPCSyncMessage: Equatable {
    case handshake(instanceId: String, profileId: String, protocolVersion: Int)
    case watermarks([ActivityWatermark])
    case pollingGroupItems([ItemRef])
    case stateVectorRequest([StateVectorRequest])
    case crdtData(ItemRef, Data)
    case deletionData([MPCDeletionEntry])
    case syncComplete
}

// MARK: - Codec

extension MPCSyncMessage {

    enum CodecError: Error, Equatable {
        case emptyData
        case unknownTag(UInt8)
        case malformedPayload(String)
        case truncatedData
    }

    // Tag byte assignments
    private enum Tag: UInt8 {
        case handshake        = 0x01
        case watermarks       = 0x02
        case pollingGroupItems = 0x03
        case stateVectorRequest = 0x04
        case crdtData         = 0x05
        case deletionData     = 0x06
        case syncComplete     = 0x07
    }

    static func encode(_ message: MPCSyncMessage) throws -> Data {
        let encoder = JSONEncoder()

        switch message {
        case .handshake(let instanceId, let profileId, let protocolVersion):
            struct Payload: Encodable {
                let instanceId: String
                let profileId: String
                let protocolVersion: Int
            }
            var data = Data([Tag.handshake.rawValue])
            data.append(try encoder.encode(Payload(instanceId: instanceId, profileId: profileId, protocolVersion: protocolVersion)))
            return data

        case .watermarks(let wm):
            var data = Data([Tag.watermarks.rawValue])
            data.append(try encoder.encode(wm))
            return data

        case .pollingGroupItems(let items):
            var data = Data([Tag.pollingGroupItems.rawValue])
            data.append(try encoder.encode(items))
            return data

        case .stateVectorRequest(let requests):
            var data = Data([Tag.stateVectorRequest.rawValue])
            data.append(try encoder.encode(requests))
            return data

        case .crdtData(let ref, let crdtBytes):
            // Format: [tag][4-byte big-endian header length][header JSON][raw CRDT bytes]
            let headerJSON = try encoder.encode(ref)
            var data = Data([Tag.crdtData.rawValue])
            let length = UInt32(headerJSON.count)
            withUnsafeBytes(of: length.bigEndian) { data.append(contentsOf: $0) }
            data.append(headerJSON)
            data.append(crdtBytes)
            return data

        case .deletionData(let entries):
            var data = Data([Tag.deletionData.rawValue])
            data.append(try encoder.encode(entries))
            return data

        case .syncComplete:
            return Data([Tag.syncComplete.rawValue])
        }
    }

    static func decode(_ data: Data) throws -> MPCSyncMessage {
        guard !data.isEmpty else { throw CodecError.emptyData }

        let tagByte = data[data.startIndex]
        guard let tag = Tag(rawValue: tagByte) else {
            throw CodecError.unknownTag(tagByte)
        }

        let decoder = JSONDecoder()
        let payload = data.dropFirst()

        switch tag {
        case .handshake:
            struct Payload: Decodable {
                let instanceId: String
                let profileId: String
                let protocolVersion: Int
            }
            let p = try decoder.decode(Payload.self, from: payload)
            return .handshake(instanceId: p.instanceId, profileId: p.profileId, protocolVersion: p.protocolVersion)

        case .watermarks:
            return .watermarks(try decoder.decode([ActivityWatermark].self, from: payload))

        case .pollingGroupItems:
            return .pollingGroupItems(try decoder.decode([ItemRef].self, from: payload))

        case .stateVectorRequest:
            return .stateVectorRequest(try decoder.decode([StateVectorRequest].self, from: payload))

        case .crdtData:
            // [4-byte big-endian header length][header JSON][raw CRDT bytes]
            guard payload.count >= 4 else { throw CodecError.truncatedData }
            let b = Array(payload.prefix(4))
            let headerLength = UInt32(b[0]) << 24 | UInt32(b[1]) << 16 | UInt32(b[2]) << 8 | UInt32(b[3])
            let afterLength = payload.dropFirst(4)
            guard afterLength.count >= Int(headerLength) else { throw CodecError.truncatedData }
            let headerData = afterLength.prefix(Int(headerLength))
            let crdtBytes = afterLength.dropFirst(Int(headerLength))
            let ref = try decoder.decode(ItemRef.self, from: headerData)
            return .crdtData(ref, Data(crdtBytes))

        case .deletionData:
            return .deletionData(try decoder.decode([MPCDeletionEntry].self, from: payload))

        case .syncComplete:
            return .syncComplete
        }
    }
}
