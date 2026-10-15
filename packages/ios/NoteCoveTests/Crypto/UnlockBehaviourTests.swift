import XCTest
@testable import NoteCove

/// Argon2id at production cost (64 MiB, t=3) is slow and memory hungry: unlock must not block the
/// main thread, must report progress and honour cancellation, and must stay within a sane footprint.
final class UnlockBehaviourTests: XCTestCase {
    private var dirs: [URL] = []

    override func tearDown() {
        for d in dirs { try? FileManager.default.removeItem(at: d) }
        dirs = []
        super.tearDown()
    }

    private func newSd() throws -> URL {
        let d = FileManager.default.temporaryDirectory.appendingPathComponent("sd-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        dirs.append(d)
        return d
    }

    private func physFootprintBytes() -> UInt64 {
        var info = task_vm_info_data_t()
        var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<integer_t>.size)
        let kr = withUnsafeMutablePointer(to: &info) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
                task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count)
            }
        }
        return kr == KERN_SUCCESS ? info.phys_footprint : 0
    }

    func testSlotWithLargerCostThanTheDefaultStillUnlocks() async throws {
        let sd = try newSd()
        let heavy = SDArgon2Params(memoryKiB: 96 * 1024, iterations: 4, parallelism: 2)
        let created = try await SDKeyMaterial(sdURL: sd, argon2: heavy).create(passphrase: "heavy")
        // Unlocking reads the cost from the slot, not from the reader's own defaults
        let result = await SDKeyMaterial(sdURL: sd).unlock(.passphrase("heavy"))
        guard case let .unlocked(key, _, _) = result else { return XCTFail("\(result)") }
        XCTAssertEqual(key, created.contentKey)
    }

    func testProgressIsReportedOffTheMainThread() async throws {
        let sd = try newSd()
        let cheap = SDArgon2Params(memoryKiB: 1024, iterations: 1, parallelism: 1)
        _ = try await SDKeyMaterial(sdURL: sd, argon2: cheap).create(passphrase: "p")
        let events = Locked<[(SDUnlockProgress, Bool)]>([])
        let result = await SDKeyMaterial(sdURL: sd).unlock(.passphrase("p")) { progress in
            events.mutate { $0.append((progress, Thread.isMainThread)) }
        }
        guard case .unlocked = result else { return XCTFail("\(result)") }
        let seen = events.value
        XCTAssertEqual(seen.map(\.0), [.derivingKey(slot: 1, of: 1)])
        XCTAssertTrue(seen.allSatisfy { !$0.1 }, "progress must not be delivered on the main thread")
    }

    func testMainThreadStaysResponsiveDuringAProductionCostUnlock() async throws {
        let sd = try newSd()
        _ = try await SDKeyMaterial(sdURL: sd).create(passphrase: "slow") // production cost
        let unlocking = Task { await SDKeyMaterial(sdURL: sd).unlock(.passphrase("slow")) }
        var ticks = 0
        let done = Locked(false)
        Task { _ = await unlocking.value; done.mutate { $0 = true } }
        while !done.value {
            try await Task.sleep(nanoseconds: 20_000_000)
            ticks += 1
        }
        XCTAssertGreaterThanOrEqual(ticks, 5, "the main actor should keep running while Argon2id works")
    }

    func testCancelledUnlockDoesNotDeriveKeys() async throws {
        let sd = try newSd()
        _ = try await SDKeyMaterial(sdURL: sd, argon2: SDArgon2Params(memoryKiB: 1024, iterations: 1, parallelism: 1))
            .create(passphrase: "p")
        let progressed = Locked(false)
        let task = Task { () -> SDUnlockResult in
            while !Task.isCancelled { await Task.yield() }
            return await SDKeyMaterial(sdURL: sd).unlock(.passphrase("p")) { _ in progressed.mutate { $0 = true } }
        }
        task.cancel()
        let result = await task.value
        XCTAssertEqual(result, .cancelled)
        XCTAssertFalse(progressed.value)
    }

    func testPeakMemoryOfAProductionCostUnlockIsBounded() async throws {
        let sd = try newSd()
        _ = try await SDKeyMaterial(sdURL: sd).create(passphrase: "mem")
        let before = physFootprintBytes()
        let peak = Locked(before)
        let sampling = Task {
            while !Task.isCancelled {
                peak.mutate { $0 = max($0, self.physFootprintBytes()) }
                try? await Task.sleep(nanoseconds: 5_000_000)
            }
        }
        let result = await SDKeyMaterial(sdURL: sd).unlock(.passphrase("mem"))
        sampling.cancel()
        guard case .unlocked = result else { return XCTFail("\(result)") }
        let deltaMiB = Double(peak.value &- before) / 1_048_576
        print("[UnlockBehaviourTests] peak footprint increase during 64 MiB Argon2id: \(deltaMiB) MiB")
        // 64 MiB of Argon2 blocks plus overhead; a leak or duplicate allocation would show up here
        XCTAssertLessThan(deltaMiB, 160)
    }
}

final class Locked<T>: @unchecked Sendable {
    private var stored: T
    private let lock = NSLock()
    init(_ value: T) { stored = value }
    var value: T { lock.lock(); defer { lock.unlock() }; return stored }
    func mutate(_ body: (inout T) -> Void) { lock.lock(); defer { lock.unlock() }; body(&stored) }
}
