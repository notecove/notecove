import Foundation

public struct StateResult: Sendable {
    public let id: String
    public let name: String
    public let isTerminal: Bool

    public init(id: String, name: String, isTerminal: Bool) {
        self.id = id
        self.name = name
        self.isTerminal = isTerminal
    }
}

public struct ProjectResult: Sendable {
    public let id: String
    public let name: String
    public let slugPrefix: String
    public let states: [StateResult]

    public init(id: String, name: String, slugPrefix: String, states: [StateResult]) {
        self.id = id
        self.name = name
        self.slugPrefix = slugPrefix
        self.states = states
    }
}
