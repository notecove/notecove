import Foundation

struct SDFileStat: Equatable {
    /// Logical (plaintext) size for encrypted files
    let size: Int
    let modified: Date
    let isDirectory: Bool
}

/// The single entry point for reading and writing storage-directory files.
///
/// Files of a registered encrypted SD are stored as NCE1 but callers see plaintext bytes and
/// plaintext sizes/offsets, so vector clocks, watermarks and DB caches are unaffected. Paths outside
/// any registered SD, and the plaintext allowlist inside one (`SD_ID`, `SD_VERSION`, `MIGRATED_TO`,
/// `keys/*`), pass straight through. Port of `EncryptingFileSystemAdapter`
/// (`packages/shared/src/crypto/encrypting-fs-adapter.ts`).
///
/// Operations on encrypted files are serialised by one lock. Decrypted content is cached per file
/// keyed by (physical size, mtime), so an append followed by `stat`/`readFile` costs no decryption;
/// the cache is dropped whenever the owning SD locks, unlocks or is unregistered.
final class SDFileGateway: @unchecked Sendable {
    private struct CacheEntry {
        let root: String
        let size: Int
        let mtime: TimeInterval
        /// nil when the file has no complete header (empty, or torn before the header finished)
        let header: NCE1Header?
        /// Physical length through the last good frame (0 when there is no header)
        let validLength: Int
        let plain: Data
        var lastUsed: UInt64
    }

    /// The gateway the app's storage code goes through
    static let shared = SDFileGateway(registry: .shared)

    private let registry: SDKeyRegistry
    private let fm = FileManager.default
    private let lock = NSRecursiveLock()
    private let maxCachedBytes: Int
    private var cache: [String: CacheEntry] = [:]
    private var cacheBytes = 0
    private var useCounter: UInt64 = 0
    private var subscription: UUID?

    /// Where decrypted copies for external viewers are placed (see `exportPlaintextCopy`)
    let exportDirectory: URL

    init(
        registry: SDKeyRegistry,
        maxCachedBytes: Int = 64 * 1024 * 1024,
        exportDirectory: URL = FileManager.default.temporaryDirectory.appendingPathComponent("nc-plaintext-exports")
    ) {
        self.registry = registry
        self.maxCachedBytes = maxCachedBytes
        self.exportDirectory = exportDirectory
        subscription = registry.subscribe { [weak self] root in
            guard let self else { return }
            self.dropCache(forRoot: root)
            // Anything but an unlock must not leave decrypted copies behind
            if case .unlocked = registry.state(forRoot: root) { return }
            self.wipeExportedPlaintext()
        }
    }

    deinit {
        if let subscription { registry.unsubscribe(subscription) }
    }

    /// Decrypted bytes currently cached (for tests and diagnostics).
    var cachedBytes: Int { lock.lock(); defer { lock.unlock() }; return cacheBytes }

    // MARK: pass-through operations

    func fileExists(_ url: URL) -> Bool { fm.fileExists(atPath: url.path) }

    func createDirectory(_ url: URL) throws {
        try fm.createDirectory(at: url, withIntermediateDirectories: true)
    }

    func listDirectory(_ url: URL) throws -> [String] {
        try fm.contentsOfDirectory(atPath: url.path)
    }

    func deleteFile(_ url: URL) throws {
        try assertWritable(url)
        lock.lock(); defer { lock.unlock() }
        drop(key(url))
        try fm.removeItem(at: url)
    }

    func rename(_ from: URL, to: URL) throws {
        try assertWritable(from)
        try assertWritable(to)
        let a = registry.resolve(from), b = registry.resolve(to)
        if (a != nil || b != nil) && a?.root != b?.root {
            throw SDGatewayError.crossSD(from: from.path, to: to.path)
        }
        lock.lock(); defer { lock.unlock() }
        drop(key(from))
        drop(key(to))
        if fm.fileExists(atPath: to.path) {
            _ = try fm.replaceItemAt(to, withItemAt: from)
        } else {
            try fm.moveItem(at: from, to: to)
        }
    }

    // MARK: stat / read

    func stat(_ url: URL) throws -> SDFileStat {
        // Directories carry no content, so they stay visible even while the SD is locked
        let plain = try plainStat(url)
        if plain.isDirectory { return plain }
        guard let r = try encryptedTarget(url) else { return plain }
        lock.lock(); defer { lock.unlock() }
        try assertDownloaded(url)
        let st = try plainStat(url)
        if st.isDirectory { return st }
        let entry = try load(url, r, st)
        return SDFileStat(size: entry.plain.count, modified: st.modified, isDirectory: false)
    }

    func readFile(_ url: URL) throws -> Data {
        guard let r = try encryptedTarget(url) else { return try Data(contentsOf: url) }
        lock.lock(); defer { lock.unlock() }
        try assertDownloaded(url)
        return try load(url, r, try plainStat(url)).plain
    }

    func readText(_ url: URL) throws -> String {
        guard let text = String(data: try readFile(url), encoding: .utf8) else {
            throw SDGatewayError.corrupt(path: url.path, detail: "not valid UTF-8")
        }
        return text
    }

    func writeText(_ url: URL, _ text: String) throws {
        try writeFile(url, Data(text.utf8))
    }

    /// Plaintext bytes [start, end) plus the logical file size. Files written whole (uniform 64 KiB
    /// frames, as media are) are served by reading and decrypting only the overlapping frames;
    /// anything else decrypts the whole file via the cache.
    func readRange(_ url: URL, start: Int, end: Int) throws -> (data: Data, totalSize: Int) {
        guard let r = try encryptedTarget(url) else { return try plainRange(url, start, end) }
        lock.lock(); defer { lock.unlock() }
        try assertDownloaded(url)
        let st = try plainStat(url)
        if let hit = cache[key(url)], hit.size == st.size, hit.mtime == st.modified.timeIntervalSince1970 {
            return slice(hit.plain, start, end)
        }
        if let ranged = try readBlobRange(url, r, st, start, end) { return ranged }
        return slice(try load(url, r, st).plain, start, end)
    }

    // MARK: write

    /// Writes a plaintext copy of `source` (decrypted when it lives in an encrypted SD) under
    /// `exportDirectory` and returns its URL. For handing media to QuickLook and similar viewers.
    /// The copies are removed by `wipeExportedPlaintext`, which runs when any SD locks or is
    /// unregistered and at launch.
    func exportPlaintextCopy(of source: URL, named name: String) throws -> URL {
        try writeExportedPlaintext(try readFile(source), named: name)
    }

    /// Writes already-decrypted `data` under `exportDirectory` as `name` and returns its URL.
    func writeExportedPlaintext(_ data: Data, named name: String) throws -> URL {
        // Keep only the last path component so the name cannot escape the export directory
        let safeName = URL(fileURLWithPath: name).lastPathComponent
        let dir = exportDirectory.appendingPathComponent(UUID().uuidString)
        try fm.createDirectory(at: dir, withIntermediateDirectories: true)
        let destination = dir.appendingPathComponent(safeName.isEmpty ? "file" : safeName)
        try data.write(to: destination, options: .atomic)
        return destination
    }

    /// Removes one copy made by `exportPlaintextCopy` / `writeExportedPlaintext` (and its folder).
    func removeExportedPlaintext(_ url: URL) {
        try? fm.removeItem(at: url.deletingLastPathComponent())
    }

    /// Removes every decrypted copy made by `exportPlaintextCopy`.
    func wipeExportedPlaintext() {
        try? fm.removeItem(at: exportDirectory)
    }

    func writeFile(_ url: URL, _ data: Data) throws {
        try assertWritable(url)
        guard let r = try encryptedTarget(url) else {
            try assertNotUnregisteredEncryptedSD(url)
            return try data.write(to: url, options: .atomic)
        }
        lock.lock(); defer { lock.unlock() }
        let (keyId, contentKey) = try unlocked(r)
        let header = try NCE1.createHeader(keyId: keyId)
        let fileKey = NCE1.deriveFileKey(contentKey: contentKey, header: header)
        let bytes = NCE1.encodeHeader(header) + (try NCE1.encodeBlob(fileKey: fileKey, header: header, plaintext: data))
        drop(key(url))
        try bytes.write(to: url, options: .atomic)
    }

    func appendFile(_ url: URL, _ data: Data) throws {
        try assertWritable(url)
        guard let r = try encryptedTarget(url) else {
            try assertNotUnregisteredEncryptedSD(url)
            return try appendPlain(url, data)
        }
        lock.lock(); defer { lock.unlock() }
        try appendEncrypted(url, r, data)
    }

    private func appendPlain(_ url: URL, _ data: Data) throws {
        guard fm.fileExists(atPath: url.path) else { return try data.write(to: url, options: .atomic) }
        let handle = try FileHandle(forWritingTo: url)
        defer { try? handle.close() }
        try handle.seekToEnd()
        try handle.write(contentsOf: data)
    }

    private func appendEncrypted(_ url: URL, _ r: ResolvedTarget, _ data: Data) throws {
        let (keyId, contentKey) = try unlocked(r)
        var entry: CacheEntry?
        if fm.fileExists(atPath: url.path) { entry = try load(url, r, try plainStat(url)) }
        try assertStillUnlocked(r, keyId)

        guard let existing = entry, let header = existing.header else {
            // New file, or one that never got a complete header: start a fresh one.
            let header = try NCE1.createHeader(keyId: keyId)
            let fileKey = NCE1.deriveFileKey(contentKey: contentKey, header: header)
            let bytes = NCE1.encodeHeader(header) + (try NCE1.encodeFrame(fileKey: fileKey, header: header, plaintext: data))
            drop(key(url))
            try bytes.write(to: url, options: .atomic)
            return
        }

        let fileKey = NCE1.deriveFileKey(contentKey: contentKey, header: header)
        let frame = try NCE1.encodeFrame(fileKey: fileKey, header: header, plaintext: data)
        if existing.size > existing.validLength {
            // Cut back our own torn tail so the new frame lands on a frame boundary.
            let raw = try Data(contentsOf: url)
            try assertStillUnlocked(r, keyId)
            drop(key(url))
            try (raw.prefix(existing.validLength) + frame).write(to: url, options: .atomic)
            return
        }

        let handle = try FileHandle(forWritingTo: url)
        defer { try? handle.close() }
        try handle.seekToEnd()
        try handle.write(contentsOf: frame)
        try handle.synchronize()
        extendCache(url, existing, data, frame)
    }

    /// Extend the cache in place so a following stat/read needs no decryption.
    private func extendCache(_ url: URL, _ entry: CacheEntry, _ data: Data, _ frame: Data) {
        let path = key(url)
        guard cache[path]?.lastUsed == entry.lastUsed, let st = try? plainStat(url) else { return drop(path) }
        let validLength = entry.validLength + frame.count
        guard st.size == validLength else { return drop(path) } // someone else wrote too
        drop(path)
        store(path, CacheEntry(
            root: entry.root, size: st.size, mtime: st.modified.timeIntervalSince1970, header: entry.header,
            validLength: validLength, plain: entry.plain + data, lastUsed: 0))
    }

    // MARK: internals

    /// Cache key: the registry's normalised spelling, so `/var/x` and `/private/var/x` share one entry
    private func key(_ url: URL) -> String { SDKeyRegistry.normalize(url) }

    /// Fail closed: a write the registry did not claim must not land in an encrypted SD as plaintext.
    /// Walks up to the folder holding `SD_ID` and refuses if that folder also holds `keys/KEYINFO`
    /// (the plaintext marker of an encrypted SD), except for the plaintext allowlist.
    private func assertNotUnregisteredEncryptedSD(_ url: URL) throws {
        var dir = url.deletingLastPathComponent()
        var relative = url.lastPathComponent
        while dir.path.count > 1 {
            if fm.fileExists(atPath: dir.appendingPathComponent("SD_ID").path) {
                guard fm.fileExists(atPath: dir.appendingPathComponent("keys/KEYINFO").path),
                      !Self.isPlaintextAllowlisted(relative) else { return }
                throw SDGatewayError.unregisteredEncryptedSD(path: url.path)
            }
            relative = dir.lastPathComponent + "/" + relative
            dir = dir.deletingLastPathComponent()
        }
    }

    private struct ResolvedTarget {
        let root: String
        let state: SDKeyState
    }

    private static let plaintextNames: Set<String> = ["SD_ID", "SD_VERSION", "MIGRATED_TO", "keys/KEYINFO"]

    private static func isPlaintextAllowlisted(_ relative: String) -> Bool {
        if plaintextNames.contains(relative) { return true }
        return relative.hasPrefix("keys/") && relative.hasSuffix(".slot") && !relative.dropFirst(5).contains("/")
    }

    /// The encrypted-SD target for `url`, or nil if the path is not subject to encryption.
    private func encryptedTarget(_ url: URL) throws -> ResolvedTarget? {
        guard let r = registry.resolve(url), !Self.isPlaintextAllowlisted(r.relative) else { return nil }
        if url.pathExtension == "yjson" { throw SDGatewayError.legacyYjson(path: url.path) }
        if case .locked = r.state { throw SDGatewayError.locked(root: r.root) }
        return ResolvedTarget(root: r.root, state: r.state)
    }

    private func unlocked(_ r: ResolvedTarget) throws -> (keyId: Data, contentKey: Data) {
        guard case let .unlocked(keyId, contentKey) = r.state else { throw SDGatewayError.locked(root: r.root) }
        return (keyId, contentKey)
    }

    /// Throw if the SD was locked, replaced or re-keyed since `keyId` was read.
    private func assertStillUnlocked(_ r: ResolvedTarget, _ keyId: Data) throws {
        guard case let .unlocked(now, _)? = registry.state(forRoot: r.root), now == keyId else {
            throw SDGatewayError.locked(root: r.root)
        }
    }

    private func assertWritable(_ url: URL) throws {
        guard registry.isFrozen(url), url.lastPathComponent != "MIGRATED_TO" else { return }
        throw SDGatewayError.frozen(path: url.path)
    }

    /// An evicted cloud file shows up as a hidden `.name.icloud` stub with the real file absent.
    private func assertDownloaded(_ url: URL) throws {
        guard !fm.fileExists(atPath: url.path) else { return }
        let stub = url.deletingLastPathComponent().appendingPathComponent(".\(url.lastPathComponent).icloud")
        if fm.fileExists(atPath: stub.path) { throw SDGatewayError.notDownloaded(path: url.path) }
    }

    private func plainStat(_ url: URL) throws -> SDFileStat {
        let attrs = try fm.attributesOfItem(atPath: url.path)
        return SDFileStat(
            size: (attrs[.size] as? NSNumber)?.intValue ?? 0,
            modified: (attrs[.modificationDate] as? Date) ?? .distantPast,
            isDirectory: (attrs[.type] as? FileAttributeType) == .typeDirectory)
    }

    private func plainRange(_ url: URL, _ start: Int, _ end: Int) throws -> (data: Data, totalSize: Int) {
        let total = try plainStat(url).size
        let from = max(0, start), to = min(end, total)
        guard to > from else { return (Data(), total) }
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        try handle.seek(toOffset: UInt64(from))
        return (try handle.read(upToCount: to - from) ?? Data(), total)
    }

    private func slice(_ plain: Data, _ start: Int, _ end: Int) -> (data: Data, totalSize: Int) {
        let from = max(0, start), to = max(from, min(end, plain.count))
        return (from >= plain.count ? Data() : Data(plain[plain.startIndex + from..<plain.startIndex + to]), plain.count)
    }

    private static func startsWithMagic(_ raw: Data) -> Bool {
        let n = min(raw.count, NCE1.magic.count)
        return raw.prefix(n) == NCE1.magic.prefix(n)
    }

    /// Ranged read of a uniform-frame file, or nil if the file is not one.
    private func readBlobRange(
        _ url: URL, _ r: ResolvedTarget, _ st: SDFileStat, _ start: Int, _ end: Int
    ) throws -> (data: Data, totalSize: Int)? {
        let blob = NCE1.blobFrameBytes
        let stride = blob + NCE1.frameOverheadBytes
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        let head = try handle.read(upToCount: NCE1.headerBytes + 4) ?? Data()
        guard head.count == NCE1.headerBytes + 4, Self.startsWithMagic(head) else { return nil }
        let firstLen = Int(head[NCE1.headerBytes]) | Int(head[NCE1.headerBytes + 1]) << 8
            | Int(head[NCE1.headerBytes + 2]) << 16 | Int(head[NCE1.headerBytes + 3]) << 24
        let body = st.size - NCE1.headerBytes
        if firstLen != blob && body != firstLen + NCE1.frameOverheadBytes { return nil }
        let frameCount = (body + stride - 1) / stride
        let lastLen = body - (frameCount - 1) * stride - NCE1.frameOverheadBytes
        guard lastLen > 0, lastLen <= blob else { return nil }
        let logicalSize = (frameCount - 1) * blob + lastLen

        let from = max(0, start), to = min(end, logicalSize)
        guard to > from else { return (Data(), logicalSize) }

        guard let header = try? NCE1.decodeHeader(head) else { return nil }
        let (keyId, contentKey) = try unlocked(r)
        guard header.keyId == keyId else { return nil } // let the full path report it
        let firstFrame = from / blob, lastFrame = (to - 1) / blob
        try handle.seek(toOffset: UInt64(NCE1.headerBytes + firstFrame * stride))
        let chunkEnd = min(NCE1.headerBytes + (lastFrame + 1) * stride, st.size)
        let chunk = try handle.read(upToCount: chunkEnd - (NCE1.headerBytes + firstFrame * stride)) ?? Data()
        try assertStillUnlocked(r, keyId)

        let fileKey = NCE1.deriveFileKey(contentKey: contentKey, header: header)
        let synthetic = head.prefix(NCE1.headerBytes) + chunk
        var out = Data()
        for i in firstFrame...lastFrame {
            let physical = NCE1.headerBytes + (i - firstFrame) * stride
            let length = i == frameCount - 1 ? lastLen : blob
            guard physical + 4 <= synthetic.count,
                  Int(synthetic[physical]) | Int(synthetic[physical + 1]) << 8
                    | Int(synthetic[physical + 2]) << 16 | Int(synthetic[physical + 3]) << 24 == length
            else { return nil } // not the uniform layout we assumed
            let info = NCE1FrameInfo(physicalOffset: physical, logicalOffset: i * blob, plaintextLength: length)
            let plain: Data
            // Not authenticating here is not proof of damage (a torn final frame is tolerated by the
            // whole-file path), so let that path decide.
            do { plain = try NCE1.decryptFrame(fileKey: fileKey, file: synthetic, frame: info) }
            catch { return nil }
            let frameStart = i * blob
            out.append(plain.subdata(in: (max(from, frameStart) - frameStart)..<min(to - frameStart, plain.count)))
        }
        return (out, logicalSize)
    }

    // MARK: cache

    /// Bring the cache entry for `url` up to date with the file on disk.
    private func load(_ url: URL, _ r: ResolvedTarget, _ st: SDFileStat) throws -> CacheEntry {
        let path = key(url)
        if var hit = cache[path], hit.size == st.size, hit.mtime == st.modified.timeIntervalSince1970 {
            useCounter += 1
            hit.lastUsed = useCounter
            cache[path] = hit
            return hit
        }
        let (keyId, contentKey) = try unlocked(r)
        let raw = try Data(contentsOf: url)
        // A lock during the read must not leave a decrypted entry behind
        try assertStillUnlocked(r, keyId)
        let mtime = st.modified.timeIntervalSince1970

        if raw.isEmpty || (raw.count < NCE1.headerBytes && Self.startsWithMagic(raw)) {
            // Empty, or a crash before the first write finished its header.
            return store(path, CacheEntry(root: r.root, size: st.size, mtime: mtime, header: nil, validLength: 0, plain: Data(), lastUsed: 0))
        }
        guard Self.startsWithMagic(raw) else { throw SDGatewayError.plaintextInEncryptedSD(path: path) }

        let header: NCE1Header
        do { header = try NCE1.decodeHeader(raw) }
        catch { throw SDGatewayError.corrupt(path: path, detail: "\(error)") }
        guard header.keyId == keyId else { throw SDGatewayError.keyMismatch(path: path) }

        let fileKey = NCE1.deriveFileKey(contentKey: contentKey, header: header)
        let decoded: NCE1DecodeResult
        do {
            // The content key was verified when the SD was unlocked and the key id matches, so a
            // bad final frame is a torn write, not a wrong key.
            decoded = try NCE1.decodeFile(fileKey: fileKey, file: raw, tolerateFinalFrameAuthFailure: true)
        } catch { throw SDGatewayError.corrupt(path: path, detail: "\(error)") }
        return store(path, CacheEntry(
            root: r.root, size: st.size, mtime: mtime, header: header,
            validLength: decoded.validLength, plain: decoded.plaintext, lastUsed: 0))
    }

    @discardableResult
    private func store(_ path: String, _ entry: CacheEntry) -> CacheEntry {
        var entry = entry
        drop(path)
        useCounter += 1
        entry.lastUsed = useCounter
        cache[path] = entry
        cacheBytes += entry.plain.count
        // Evict least recently used until within budget (a single oversized entry is not kept)
        while cacheBytes > maxCachedBytes, let oldest = cache.min(by: { $0.value.lastUsed < $1.value.lastUsed }) {
            drop(oldest.key)
        }
        return entry
    }

    private func drop(_ path: String) {
        guard let entry = cache.removeValue(forKey: path) else { return }
        cacheBytes -= entry.plain.count
    }

    private func dropCache(forRoot root: String) {
        lock.lock(); defer { lock.unlock() }
        for (path, entry) in cache where entry.root == root { drop(path) }
    }
}
