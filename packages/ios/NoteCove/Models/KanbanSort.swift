import Foundation

// Kanban column sorting (GH #54).
// Swift port of `shared/src/utils/kanban-sort.ts`; both are checked against
// `shared/src/utils/__fixtures__/kanban-sort-cases.json`, so keep the rules identical:
// - Direction follows the stored value. Priority 1 is the highest, so priority `asc` puts 1 first.
// - A task with no value for a criterion goes last, whichever the direction.
// - Ties on every criterion fall back to last modified, newest first.
// - Type orders by the position of the task's first type in the project's type list.
// - Tag orders by the part of the task's matching tags after the prefix; the smallest wins.
//   The prefix ignores case and a leading `#`.

enum KanbanSortKey: String {
    case priority, created, modified, type, tag

    var label: String {
        switch self {
        case .priority: return "Priority"
        case .created: return "Created"
        case .modified: return "Last modified"
        case .type: return "Type"
        case .tag: return "Tag"
        }
    }
}

enum KanbanSortDirection: String {
    case asc, desc
}

/// How a tag suffix is compared: as a number, with digit runs numeric inside text, or as text
enum KanbanTagSortMode: String {
    case numeric, natural, lexical
}

struct KanbanSortCriterion: Equatable {
    var key: KanbanSortKey
    var direction: KanbanSortDirection
    /// Tag key only: tags starting with this prefix (with or without `#`) are the sort values
    var tagPrefix: String?
    var tagMode: KanbanTagSortMode = .numeric

    /// The direction in words for the key, e.g. priority `asc` is "highest first"
    var directionLabel: String {
        switch (key, direction) {
        case (.priority, .asc): return "highest first"
        case (.priority, .desc): return "lowest first"
        case (.created, .asc), (.modified, .asc): return "oldest first"
        case (.created, .desc), (.modified, .desc): return "newest first"
        case (.type, .asc): return "type list order"
        case (.type, .desc): return "reverse type list order"
        case (.tag, .asc): return "smallest first"
        case (.tag, .desc): return "largest first"
        }
    }
}

/// Task data the comparator needs, independent of the app's task type
struct KanbanSortable {
    var priority: Int?
    /// Creation time, ms since epoch
    var createdAt: Int64
    /// Last modification time, ms since epoch
    var modifiedAt: Int64
    var typeIds: [String]
    /// Hashtags, with or without the leading `#`
    var hashtags: [String]
}

struct KanbanColumnSort: Equatable {
    static let maxCriteria = 2

    var criteria: [KanbanSortCriterion]

    /// Parse a column's sort from its JSON string. nil means "not sorted" (missing or unusable).
    static func parse(json: String?) -> KanbanColumnSort? {
        guard let json = json, !json.isEmpty,
              let data = json.data(using: .utf8),
              let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let raw = root["criteria"] as? [[String: Any]] else { return nil }

        let criteria: [KanbanSortCriterion] = raw.compactMap { entry in
            guard let key = (entry["key"] as? String).flatMap(KanbanSortKey.init(rawValue:)),
                  let direction = (entry["direction"] as? String).flatMap(KanbanSortDirection.init(rawValue:))
            else { return nil }
            var criterion = KanbanSortCriterion(key: key, direction: direction)
            if key == .tag {
                criterion.tagPrefix = entry["tagPrefix"] as? String
                criterion.tagMode = (entry["tagMode"] as? String).flatMap(KanbanTagSortMode.init(rawValue:)) ?? .numeric
            }
            return criterion
        }
        let kept = Array(criteria.prefix(maxCriteria))
        return kept.isEmpty ? nil : KanbanColumnSort(criteria: kept)
    }

    /// One-line summary for a column header; same wording as desktop's `describeColumnSort`
    var summary: String {
        "Sorted by " + criteria.map { criterion -> String in
            if criterion.key != .tag {
                return "\(criterion.key.label) (\(criterion.directionLabel))"
            }
            let prefix = KanbanSorter.normalizePrefix(criterion.tagPrefix ?? "")
            let name = prefix.isEmpty ? "Tag" : "Tag \(prefix)"
            return "\(name) (\(criterion.directionLabel), \(criterion.tagMode.rawValue))"
        }.joined(separator: ", then ")
    }
}

enum KanbanSorter {

    /// A sort value that is present. nil means missing, which always sorts last.
    private enum Value {
        case number(Double)
        case text(String)
    }

    static func normalizePrefix(_ prefix: String) -> String {
        (prefix.hasPrefix("#") ? String(prefix.dropFirst()) : prefix).lowercased()
    }

    /// Return a new array ordered by the column sort. `toSortable` is called once per item.
    /// `typeOrder` is the project's type IDs in display order.
    static func sort<T>(
        _ items: [T],
        toSortable: (T) -> KanbanSortable,
        sort: KanbanColumnSort,
        typeOrder: [String]
    ) -> [T] {
        var typeIndex: [String: Int] = [:]
        for (index, id) in typeOrder.enumerated() where typeIndex[id] == nil { typeIndex[id] = index }

        // Decorate, sort, undecorate: compute every key once instead of once per comparison.
        let decorated = items.enumerated().map { index, item -> (item: T, index: Int, modifiedAt: Int64, values: [Value?]) in
            let task = toSortable(item)
            return (item, index, task.modifiedAt, sort.criteria.map { value(of: task, for: $0, typeIndex: typeIndex) })
        }

        let ordered = decorated.sorted { a, b in
            for (i, criterion) in sort.criteria.enumerated() {
                switch (a.values[i], b.values[i]) {
                case (nil, nil): continue
                case (nil, _): return false
                case (_, nil): return true
                case let (va?, vb?):
                    let diff = compare(va, vb, criterion: criterion)
                    if diff != 0 { return criterion.direction == .asc ? diff < 0 : diff > 0 }
                }
            }
            if a.modifiedAt != b.modifiedAt { return a.modifiedAt > b.modifiedAt }
            return a.index < b.index
        }
        return ordered.map(\.item)
    }

    // MARK: - Values

    private static func value(of task: KanbanSortable, for criterion: KanbanSortCriterion, typeIndex: [String: Int]) -> Value? {
        switch criterion.key {
        case .priority: return task.priority.map { .number(Double($0)) }
        case .created: return .number(Double(task.createdAt))
        case .modified: return .number(Double(task.modifiedAt))
        case .type: return task.typeIds.first.flatMap { typeIndex[$0] }.map { .number(Double($0)) }
        case .tag: return tagValue(of: task, criterion: criterion)
        }
    }

    private static func tagValue(of task: KanbanSortable, criterion: KanbanSortCriterion) -> Value? {
        let prefix = normalizePrefix(criterion.tagPrefix ?? "")
        if prefix.isEmpty { return nil }
        var best: Value?
        for tag in task.hashtags {
            let name = tag.hasPrefix("#") ? String(tag.dropFirst()) : tag
            guard name.lowercased().hasPrefix(prefix) else { continue }
            // Prefix length is in the lowercased text; ASCII tags keep the same length either way.
            let suffix = String(name.dropFirst(prefix.count))
            let candidate: Value
            if criterion.tagMode == .numeric, isPlainNumber(suffix), let n = Double(suffix) {
                candidate = .number(n)
            } else {
                candidate = .text(suffix)
            }
            if best == nil || compare(candidate, best!, criterion: criterion) < 0 { best = candidate }
        }
        return best
    }

    /// `^\d+(\.\d+)?$`
    private static func isPlainNumber(_ text: String) -> Bool {
        let parts = text.split(separator: ".", maxSplits: 1, omittingEmptySubsequences: false)
        guard parts.count <= 2 else { return false }
        return parts.allSatisfy { !$0.isEmpty && $0.allSatisfy { $0.isASCII && $0.isNumber } }
    }

    // MARK: - Comparison (negative: a before b)

    private static func compare(_ a: Value, _ b: Value, criterion: KanbanSortCriterion) -> Int {
        guard criterion.key == .tag else { return compareNumbers(a, b) }
        switch criterion.tagMode {
        case .numeric: return compareNumericThenText(a, b)
        case .natural: return compareNatural(text(a), text(b))
        case .lexical: return compareLexical(text(a), text(b))
        }
    }

    private static func number(_ v: Value) -> Double {
        if case .number(let n) = v { return n }
        return 0
    }

    private static func text(_ v: Value) -> String {
        switch v {
        case .text(let s): return s
        case .number(let n): return String(n)
        }
    }

    private static func compareNumbers(_ a: Value, _ b: Value) -> Int {
        let x = number(a), y = number(b)
        return x < y ? -1 : (x > y ? 1 : 0)
    }

    /// Lexical compare on lower-cased text, by Unicode scalar (equals JS code-unit order for ASCII)
    private static func compareLexical(_ a: String, _ b: String) -> Int {
        let x = Array(a.lowercased().unicodeScalars.map(\.value))
        let y = Array(b.lowercased().unicodeScalars.map(\.value))
        for (cx, cy) in zip(x, y) where cx != cy { return cx < cy ? -1 : 1 }
        return x.count == y.count ? 0 : (x.count < y.count ? -1 : 1)
    }

    /// Numbers before non-numbers; numbers by value, non-numbers as text
    private static func compareNumericThenText(_ a: Value, _ b: Value) -> Int {
        switch (a, b) {
        case (.number, .number): return compareNumbers(a, b)
        case (.number, .text): return -1
        case (.text, .number): return 1
        case (.text(let x), .text(let y)): return compareLexical(x, y)
        }
    }

    /// Split into alternating text and digit runs: `a10b` gives `a`, `10`, `b`
    private static func chunks(_ text: String) -> [String] {
        var result: [String] = []
        var current = ""
        var currentIsDigit = false
        for ch in text.lowercased() {
            let isDigit = ch.isASCII && ch.isNumber
            if !current.isEmpty && isDigit != currentIsDigit {
                result.append(current)
                current = ""
            }
            current.append(ch)
            currentIsDigit = isDigit
        }
        if !current.isEmpty { result.append(current) }
        return result
    }

    private static func compareNatural(_ a: String, _ b: String) -> Int {
        let x = chunks(a), y = chunks(b)
        for (cx, cy) in zip(x, y) {
            let bothDigits = (cx.first?.isNumber ?? false) && (cy.first?.isNumber ?? false)
            let diff: Int
            if bothDigits {
                let nx = Double(cx) ?? 0, ny = Double(cy) ?? 0
                diff = nx < ny ? -1 : (nx > ny ? 1 : 0)
            } else {
                diff = compareLexical(cx, cy)
            }
            if diff != 0 { return diff }
        }
        return x.count == y.count ? 0 : (x.count < y.count ? -1 : 1)
    }
}
