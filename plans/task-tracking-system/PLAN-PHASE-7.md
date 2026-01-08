# Phase 7: iOS Support - Detailed Plan

**Status:** 🟥 To Do
**Parent:** [PLAN.md](./PLAN.md)
**Depends on:** [Phase 2](./PLAN-PHASE-2.md)

---

## Overview

This phase extends iOS support for the task tracking system:

- Bridge extensions for task/project operations
- Swift models for tasks and projects
- SwiftUI views for task cards, detail, and Kanban
- Integration with existing iOS folder views
- XCTest UI tests for all new views

---

## 7.1: iOS Bridge Extensions

### 7.1.1: Task Bridge Methods

File: `packages/ios/NoteCove/Storage/NoteEditorBridge.swift`

Extend the existing bridge with task-specific methods:

```swift
// Add to NoteEditorBridge class

// MARK: - Task Operations

/// Extract task metadata from a note document
func extractTaskMetadata(noteId: String) -> TaskMetadata? {
    // Call JS: window.bridge.extractTaskMetadata(noteId)
    let result = evaluateJS("window.bridge.extractTaskMetadata('\(noteId)')")
    return parseTaskMetadata(result)
}

/// Create a new task
func createTask(_ params: CreateTaskParams, completion: @escaping (Result<Task, Error>) -> Void) {
    let json = params.toJSON()
    evaluateJSAsync("window.bridge.createTask(\(json))") { result in
        switch result {
        case .success(let data):
            completion(.success(Task.from(json: data)))
        case .failure(let error):
            completion(.failure(error))
        }
    }
}

/// Update task properties
func updateTask(_ taskId: String, updates: TaskUpdate, completion: @escaping (Result<Task, Error>) -> Void) {
    let json = updates.toJSON()
    evaluateJSAsync("window.bridge.updateTask('\(taskId)', \(json))") { result in
        switch result {
        case .success(let data):
            completion(.success(Task.from(json: data)))
        case .failure(let error):
            completion(.failure(error))
        }
    }
}

/// Update task state
func updateTaskState(_ taskId: String, stateId: String, completion: @escaping (Result<Void, Error>) -> Void) {
    evaluateJSAsync("window.bridge.updateTaskState('\(taskId)', '\(stateId)')") { result in
        completion(result.map { _ in () })
    }
}

/// Set task parent
func setTaskParent(_ taskId: String, parentTaskId: String?, completion: @escaping (Result<Void, Error>) -> Void) {
    let parentArg = parentTaskId.map { "'\($0)'" } ?? "null"
    evaluateJSAsync("window.bridge.setTaskParent('\(taskId)', \(parentArg))") { result in
        completion(result.map { _ in () })
    }
}

/// Add blocking relationship
func addBlockingTask(_ taskId: String, blockerTaskId: String, completion: @escaping (Result<Void, Error>) -> Void) {
    evaluateJSAsync("window.bridge.addBlockingTask('\(taskId)', '\(blockerTaskId)')") { result in
        completion(result.map { _ in () })
    }
}

/// Remove blocking relationship
func removeBlockingTask(_ taskId: String, blockerTaskId: String, completion: @escaping (Result<Void, Error>) -> Void) {
    evaluateJSAsync("window.bridge.removeBlockingTask('\(taskId)', '\(blockerTaskId)')") { result in
        completion(result.map { _ in () })
    }
}

/// Get child tasks
func getChildTasks(_ taskId: String, completion: @escaping (Result<[Task], Error>) -> Void) {
    evaluateJSAsync("window.bridge.getChildTasks('\(taskId)')") { result in
        switch result {
        case .success(let data):
            completion(.success(Task.arrayFrom(json: data)))
        case .failure(let error):
            completion(.failure(error))
        }
    }
}

/// Get blocking tasks
func getBlockingTasks(_ taskId: String, completion: @escaping (Result<[Task], Error>) -> Void) {
    evaluateJSAsync("window.bridge.getBlockingTasks('\(taskId)')") { result in
        switch result {
        case .success(let data):
            completion(.success(Task.arrayFrom(json: data)))
        case .failure(let error):
            completion(.failure(error))
        }
    }
}

/// List tasks with filter
func listTasks(filter: TaskFilter, completion: @escaping (Result<[Task], Error>) -> Void) {
    let json = filter.toJSON()
    evaluateJSAsync("window.bridge.listTasks(\(json))") { result in
        switch result {
        case .success(let data):
            completion(.success(Task.arrayFrom(json: data)))
        case .failure(let error):
            completion(.failure(error))
        }
    }
}

/// Get ready tasks
func getReadyTasks(projectId: String?, completion: @escaping (Result<ReadyTasksResult, Error>) -> Void) {
    let projectArg = projectId.map { "'\($0)'" } ?? "null"
    evaluateJSAsync("window.bridge.getReadyTasks(\(projectArg))") { result in
        switch result {
        case .success(let data):
            completion(.success(ReadyTasksResult.from(json: data)))
        case .failure(let error):
            completion(.failure(error))
        }
    }
}
```

- [ ] 🟥 Add extractTaskMetadata() method
- [ ] 🟥 Add createTask() method
- [ ] 🟥 Add updateTask() method
- [ ] 🟥 Add updateTaskState() method
- [ ] 🟥 Add setTaskParent() method
- [ ] 🟥 Add addBlockingTask() / removeBlockingTask() methods
- [ ] 🟥 Add getChildTasks() method
- [ ] 🟥 Add getBlockingTasks() method
- [ ] 🟥 Add listTasks() method
- [ ] 🟥 Add getReadyTasks() method
- [ ] 🟥 Update plan docs

### 7.1.2: Project Bridge Methods

```swift
// Add to NoteEditorBridge class

// MARK: - Project Operations

/// Get all projects
func getProjects(completion: @escaping (Result<[Project], Error>) -> Void) {
    evaluateJSAsync("window.bridge.getProjects()") { result in
        switch result {
        case .success(let data):
            completion(.success(Project.arrayFrom(json: data)))
        case .failure(let error):
            completion(.failure(error))
        }
    }
}

/// Get a project by ID
func getProject(_ projectId: String, completion: @escaping (Result<Project, Error>) -> Void) {
    evaluateJSAsync("window.bridge.getProject('\(projectId)')") { result in
        switch result {
        case .success(let data):
            completion(.success(Project.from(json: data)))
        case .failure(let error):
            completion(.failure(error))
        }
    }
}

/// Create a new project
func createProject(_ params: CreateProjectParams, completion: @escaping (Result<Project, Error>) -> Void) {
    let json = params.toJSON()
    evaluateJSAsync("window.bridge.createProject(\(json))") { result in
        switch result {
        case .success(let data):
            completion(.success(Project.from(json: data)))
        case .failure(let error):
            completion(.failure(error))
        }
    }
}

/// Update project
func updateProject(_ projectId: String, updates: ProjectUpdate, completion: @escaping (Result<Project, Error>) -> Void) {
    let json = updates.toJSON()
    evaluateJSAsync("window.bridge.updateProject('\(projectId)', \(json))") { result in
        switch result {
        case .success(let data):
            completion(.success(Project.from(json: data)))
        case .failure(let error):
            completion(.failure(error))
        }
    }
}

/// Delete (archive) project
func deleteProject(_ projectId: String, completion: @escaping (Result<Void, Error>) -> Void) {
    evaluateJSAsync("window.bridge.deleteProject('\(projectId)')") { result in
        completion(result.map { _ in () })
    }
}

/// Update project states
func updateProjectStates(_ projectId: String, states: [StateConfig], completion: @escaping (Result<Void, Error>) -> Void) {
    let json = states.map { $0.toJSON() }
    evaluateJSAsync("window.bridge.updateProjectStates('\(projectId)', \(json))") { result in
        completion(result.map { _ in () })
    }
}

/// Update project types
func updateProjectTypes(_ projectId: String, types: [TypeConfig], completion: @escaping (Result<Void, Error>) -> Void) {
    let json = types.map { $0.toJSON() }
    evaluateJSAsync("window.bridge.updateProjectTypes('\(projectId)', \(json))") { result in
        completion(result.map { _ in () })
    }
}
```

- [ ] 🟥 Add getProjects() method
- [ ] 🟥 Add getProject() method
- [ ] 🟥 Add createProject() method
- [ ] 🟥 Add updateProject() method
- [ ] 🟥 Add deleteProject() method
- [ ] 🟥 Add updateProjectStates() method
- [ ] 🟥 Add updateProjectTypes() method
- [ ] 🟥 Update plan docs

### 7.1.3: Bridge Tests

File: `packages/ios/NoteCoveTests/TaskBridgeTests.swift`

```swift
import XCTest
@testable import NoteCove

class TaskBridgeTests: XCTestCase {
    var bridge: NoteEditorBridge!

    override func setUp() {
        super.setUp()
        bridge = NoteEditorBridge()
        // Set up test environment
    }

    func testExtractTaskMetadata() async throws {
        // Create a task via bridge
        let task = try await bridge.createTask(CreateTaskParams(
            title: "Test Task",
            projectId: testProjectId
        ))

        // Extract metadata
        let metadata = bridge.extractTaskMetadata(noteId: task.id)
        XCTAssertNotNil(metadata)
        XCTAssertTrue(metadata!.isTask)
    }

    func testCreateTask() async throws {
        let task = try await bridge.createTask(CreateTaskParams(
            title: "New Task",
            projectId: testProjectId,
            priority: 3
        ))

        XCTAssertEqual(task.title, "New Task")
        XCTAssertEqual(task.priority, 3)
    }

    func testUpdateTaskState() async throws {
        let task = try await createTestTask()
        try await bridge.updateTaskState(task.id, stateId: "doing")

        let updated = try await bridge.getTask(task.id)
        XCTAssertEqual(updated.stateId, "doing")
    }

    func testTaskRelationships() async throws {
        let parent = try await createTestTask()
        let child = try await createTestTask()

        try await bridge.setTaskParent(child.id, parentTaskId: parent.id)

        let children = try await bridge.getChildTasks(parent.id)
        XCTAssertEqual(children.count, 1)
        XCTAssertEqual(children[0].id, child.id)
    }
}
```

- [ ] 🟥 Write test for extractTaskMetadata
- [ ] 🟥 Write test for createTask
- [ ] 🟥 Write test for updateTaskState
- [ ] 🟥 Write test for task relationships
- [ ] 🟥 Write test for project operations
- [ ] 🟥 Update plan docs

---

## 7.2: Swift Task Models

### 7.2.1: Task Model

File: `packages/ios/NoteCove/Models/Task.swift`

```swift
import Foundation

/// Task priority (1-5, higher is more important)
typealias TaskPriority = Int

/// Task color from predefined palette
enum TaskColor: String, Codable, CaseIterable {
    case red = "#ef4444"
    case orange = "#f97316"
    case amber = "#f59e0b"
    case yellow = "#eab308"
    case lime = "#84cc16"
    case green = "#22c55e"
    case teal = "#14b8a6"
    case cyan = "#06b6d4"
    case blue = "#3b82f6"
    case violet = "#8b5cf6"
    case purple = "#a855f7"
    case pink = "#ec4899"

    var uiColor: UIColor {
        UIColor(hex: self.rawValue)!
    }
}

/// Task model
struct Task: Identifiable, Codable {
    let id: String
    let title: String
    let projectId: String
    let projectName: String
    let slugPrefix: String
    let uniquePrefix: String
    let stateId: String
    let stateName: String
    let stateColor: String
    let isTerminal: Bool
    let priority: TaskPriority
    let typeId: String?
    let typeName: String?
    let color: TaskColor?
    let parentTaskId: String?
    let parentSlug: String?
    let folderId: String
    let folderPath: String?
    let created: Date
    let modified: Date
    let childCount: Int
    let blockerCount: Int
    let hasUncompletedBlockers: Bool

    /// Short slug (e.g., "myproj-abc")
    var shortSlug: String {
        "\(slugPrefix)-\(uniquePrefix)"
    }

    /// Full slug (e.g., "myproj-abc:defghijk")
    var fullSlug: String {
        let fullUUID = uniquePrefix + id.suffix(22 - uniquePrefix.count)
        return "\(slugPrefix)-\(uniquePrefix):\(fullUUID.dropFirst(uniquePrefix.count))"
    }

    // MARK: - JSON Parsing

    static func from(json: Any) -> Task {
        guard let dict = json as? [String: Any] else {
            fatalError("Invalid task JSON")
        }

        return Task(
            id: dict["id"] as! String,
            title: dict["title"] as! String,
            projectId: dict["projectId"] as! String,
            projectName: dict["projectName"] as! String,
            slugPrefix: dict["slugPrefix"] as! String,
            uniquePrefix: dict["uniquePrefix"] as! String,
            stateId: dict["stateId"] as! String,
            stateName: dict["stateName"] as! String,
            stateColor: dict["stateColor"] as! String,
            isTerminal: dict["isTerminal"] as! Bool,
            priority: dict["priority"] as! Int,
            typeId: dict["typeId"] as? String,
            typeName: dict["typeName"] as? String,
            color: (dict["color"] as? String).flatMap { TaskColor(rawValue: $0) },
            parentTaskId: dict["parentTaskId"] as? String,
            parentSlug: dict["parentSlug"] as? String,
            folderId: dict["folderId"] as! String,
            folderPath: dict["folderPath"] as? String,
            created: Date(timeIntervalSince1970: (dict["created"] as! Double) / 1000),
            modified: Date(timeIntervalSince1970: (dict["modified"] as! Double) / 1000),
            childCount: dict["childCount"] as? Int ?? 0,
            blockerCount: dict["blockerCount"] as? Int ?? 0,
            hasUncompletedBlockers: dict["hasUncompletedBlockers"] as? Bool ?? false
        )
    }

    static func arrayFrom(json: Any) -> [Task] {
        guard let array = json as? [[String: Any]] else { return [] }
        return array.map { Task.from(json: $0) }
    }
}

/// Parameters for creating a task
struct CreateTaskParams: Codable {
    let title: String
    let projectId: String
    var typeId: String?
    var priority: TaskPriority = 3
    var parentTaskId: String?
    var folderId: String?

    func toJSON() -> String {
        let encoder = JSONEncoder()
        let data = try! encoder.encode(self)
        return String(data: data, encoding: .utf8)!
    }
}

/// Parameters for updating a task
struct TaskUpdate: Codable {
    var stateId: String?
    var priority: TaskPriority?
    var typeId: String?
    var color: TaskColor?
    var parentTaskId: String?
    var clearParent: Bool?

    func toJSON() -> String {
        let encoder = JSONEncoder()
        let data = try! encoder.encode(self)
        return String(data: data, encoding: .utf8)!
    }
}

/// Filter for listing tasks
struct TaskFilter: Codable {
    var projectId: String?
    var stateId: String?
    var typeId: String?
    var priority: TaskPriority?
    var folderId: String?
    var parentTaskId: String?
    var isTerminal: Bool?
    var hasUncompletedBlockers: Bool?
    var limit: Int = 50

    func toJSON() -> String {
        let encoder = JSONEncoder()
        let data = try! encoder.encode(self)
        return String(data: data, encoding: .utf8)!
    }
}

/// Result from getReadyTasks
struct ReadyTasksResult: Codable {
    let tasks: [Task]
    let circularWarnings: [CircularWarning]

    static func from(json: Any) -> ReadyTasksResult {
        guard let dict = json as? [String: Any] else {
            return ReadyTasksResult(tasks: [], circularWarnings: [])
        }

        let tasks = Task.arrayFrom(json: dict["tasks"] ?? [])
        let warnings = CircularWarning.arrayFrom(json: dict["circularWarnings"] ?? [])
        return ReadyTasksResult(tasks: tasks, circularWarnings: warnings)
    }
}

struct CircularWarning: Codable {
    let taskId: String
    let slug: String
    let title: String

    static func arrayFrom(json: Any) -> [CircularWarning] {
        guard let array = json as? [[String: Any]] else { return [] }
        return array.compactMap { dict in
            guard let taskId = dict["taskId"] as? String,
                  let slug = dict["slug"] as? String,
                  let title = dict["title"] as? String else { return nil }
            return CircularWarning(taskId: taskId, slug: slug, title: title)
        }
    }
}
```

- [ ] 🟥 Define TaskPriority typealias
- [ ] 🟥 Define TaskColor enum with palette
- [ ] 🟥 Define Task struct with all fields
- [ ] 🟥 Implement slug properties
- [ ] 🟥 Implement JSON parsing
- [ ] 🟥 Define CreateTaskParams
- [ ] 🟥 Define TaskUpdate
- [ ] 🟥 Define TaskFilter
- [ ] 🟥 Define ReadyTasksResult
- [ ] 🟥 Update plan docs

### 7.2.2: Project Model

File: `packages/ios/NoteCove/Models/Project.swift`

```swift
import Foundation

/// Project model
struct Project: Identifiable, Codable {
    let id: String
    let name: String
    let slugPrefix: String
    let defaultFolderId: String
    let deleted: Bool
    let created: Date
    let modified: Date
    let states: [StateConfig]
    let types: [TypeConfig]
    let taskCount: Int

    // MARK: - JSON Parsing

    static func from(json: Any) -> Project {
        guard let dict = json as? [String: Any] else {
            fatalError("Invalid project JSON")
        }

        return Project(
            id: dict["id"] as! String,
            name: dict["name"] as! String,
            slugPrefix: dict["slugPrefix"] as! String,
            defaultFolderId: dict["defaultFolderId"] as! String,
            deleted: dict["deleted"] as? Bool ?? false,
            created: Date(timeIntervalSince1970: (dict["created"] as! Double) / 1000),
            modified: Date(timeIntervalSince1970: (dict["modified"] as! Double) / 1000),
            states: StateConfig.arrayFrom(json: dict["states"] ?? []),
            types: TypeConfig.arrayFrom(json: dict["types"] ?? []),
            taskCount: dict["taskCount"] as? Int ?? 0
        )
    }

    static func arrayFrom(json: Any) -> [Project] {
        guard let array = json as? [[String: Any]] else { return [] }
        return array.map { Project.from(json: $0) }
    }
}

/// State configuration (user-definable per project)
struct StateConfig: Identifiable, Codable {
    let id: String
    let name: String
    let color: String
    let isTerminal: Bool
    let order: Int

    var uiColor: UIColor {
        UIColor(hex: color) ?? .gray
    }

    func toJSON() -> [String: Any] {
        [
            "id": id,
            "name": name,
            "color": color,
            "isTerminal": isTerminal,
            "order": order
        ]
    }

    static func arrayFrom(json: Any) -> [StateConfig] {
        guard let array = json as? [[String: Any]] else { return [] }
        return array.compactMap { dict in
            guard let id = dict["id"] as? String,
                  let name = dict["name"] as? String,
                  let color = dict["color"] as? String,
                  let isTerminal = dict["isTerminal"] as? Bool,
                  let order = dict["order"] as? Int else { return nil }
            return StateConfig(id: id, name: name, color: color, isTerminal: isTerminal, order: order)
        }
    }
}

/// Type configuration (user-definable per project)
struct TypeConfig: Identifiable, Codable {
    let id: String
    let name: String
    let order: Int

    func toJSON() -> [String: Any] {
        [
            "id": id,
            "name": name,
            "order": order
        ]
    }

    static func arrayFrom(json: Any) -> [TypeConfig] {
        guard let array = json as? [[String: Any]] else { return [] }
        return array.compactMap { dict in
            guard let id = dict["id"] as? String,
                  let name = dict["name"] as? String,
                  let order = dict["order"] as? Int else { return nil }
            return TypeConfig(id: id, name: name, order: order)
        }
    }
}

/// Parameters for creating a project
struct CreateProjectParams: Codable {
    let name: String
    let slugPrefix: String
    var defaultFolderId: String?

    func toJSON() -> String {
        let encoder = JSONEncoder()
        let data = try! encoder.encode(self)
        return String(data: data, encoding: .utf8)!
    }
}

/// Parameters for updating a project
struct ProjectUpdate: Codable {
    var name: String?
    var defaultFolderId: String?

    func toJSON() -> String {
        let encoder = JSONEncoder()
        let data = try! encoder.encode(self)
        return String(data: data, encoding: .utf8)!
    }
}
```

- [ ] 🟥 Define Project struct
- [ ] 🟥 Define StateConfig struct
- [ ] 🟥 Define TypeConfig struct
- [ ] 🟥 Define CreateProjectParams
- [ ] 🟥 Define ProjectUpdate
- [ ] 🟥 Implement JSON parsing
- [ ] 🟥 Update plan docs

### 7.2.3: Model Tests

File: `packages/ios/NoteCoveTests/TaskModelTests.swift`

```swift
import XCTest
@testable import NoteCove

class TaskModelTests: XCTestCase {
    func testTaskFromJSON() {
        let json: [String: Any] = [
            "id": "abc123",
            "title": "Test Task",
            "projectId": "proj1",
            "projectName": "My Project",
            "slugPrefix": "myproj",
            "uniquePrefix": "abc",
            "stateId": "todo",
            "stateName": "TODO",
            "stateColor": "#3b82f6",
            "isTerminal": false,
            "priority": 3,
            "folderId": "folder1",
            "created": 1704067200000.0,
            "modified": 1704067200000.0
        ]

        let task = Task.from(json: json)

        XCTAssertEqual(task.id, "abc123")
        XCTAssertEqual(task.title, "Test Task")
        XCTAssertEqual(task.shortSlug, "myproj-abc")
        XCTAssertEqual(task.priority, 3)
    }

    func testTaskColorPalette() {
        XCTAssertEqual(TaskColor.allCases.count, 12)

        for color in TaskColor.allCases {
            XCTAssertNotNil(color.uiColor)
        }
    }

    func testStateConfigFromJSON() {
        let json: [[String: Any]] = [
            ["id": "todo", "name": "TODO", "color": "#3b82f6", "isTerminal": false, "order": 0],
            ["id": "done", "name": "DONE", "color": "#22c55e", "isTerminal": true, "order": 1]
        ]

        let states = StateConfig.arrayFrom(json: json)

        XCTAssertEqual(states.count, 2)
        XCTAssertEqual(states[0].name, "TODO")
        XCTAssertFalse(states[0].isTerminal)
        XCTAssertTrue(states[1].isTerminal)
    }
}
```

- [ ] 🟥 Write test for Task JSON parsing
- [ ] 🟥 Write test for TaskColor palette
- [ ] 🟥 Write test for Project JSON parsing
- [ ] 🟥 Write test for StateConfig parsing
- [ ] 🟥 Update plan docs

---

## 7.3: iOS Task Card View

### 7.3.1: Task Card Component

File: `packages/ios/NoteCove/Views/TaskCardView.swift`

```swift
import SwiftUI

struct TaskCardView: View {
    let task: Task
    let onTap: () -> Void

    var body: some View {
        Button(action: onTap) {
            HStack(spacing: 12) {
                // State indicator
                Circle()
                    .fill(Color(UIColor(hex: task.stateColor) ?? .gray))
                    .frame(width: 10, height: 10)

                // Task color bar (if set)
                if let color = task.color {
                    Rectangle()
                        .fill(Color(color.uiColor))
                        .frame(width: 4)
                        .cornerRadius(2)
                }

                VStack(alignment: .leading, spacing: 4) {
                    // Slug
                    Text(task.shortSlug)
                        .font(.caption)
                        .foregroundColor(.secondary)

                    // Title
                    Text(task.title)
                        .font(.body)
                        .lineLimit(2)
                        .foregroundColor(.primary)

                    // Metadata row
                    HStack(spacing: 8) {
                        // Priority
                        PriorityIndicator(priority: task.priority)

                        // Type badge
                        if let typeName = task.typeName {
                            Text(typeName)
                                .font(.caption2)
                                .padding(.horizontal, 6)
                                .padding(.vertical, 2)
                                .background(Color.secondary.opacity(0.2))
                                .cornerRadius(4)
                        }

                        Spacer()

                        // Indicators
                        HStack(spacing: 4) {
                            // Child count
                            if task.childCount > 0 {
                                HStack(spacing: 2) {
                                    Image(systemName: "square.stack")
                                    Text("\(task.childCount)")
                                }
                                .font(.caption2)
                                .foregroundColor(.secondary)
                            }

                            // Blocked indicator
                            if task.hasUncompletedBlockers {
                                Image(systemName: "exclamationmark.triangle.fill")
                                    .font(.caption)
                                    .foregroundColor(.orange)
                            }
                        }
                    }
                }
            }
            .padding()
            .background(Color(.systemBackground))
            .cornerRadius(12)
            .shadow(color: .black.opacity(0.05), radius: 2, y: 1)
        }
        .buttonStyle(.plain)
    }
}

struct PriorityIndicator: View {
    let priority: Int

    var body: some View {
        HStack(spacing: 1) {
            ForEach(1...5, id: \.self) { i in
                Rectangle()
                    .fill(i <= priority ? Color.orange : Color.secondary.opacity(0.3))
                    .frame(width: 3, height: 8)
            }
        }
    }
}

// Preview
struct TaskCardView_Previews: PreviewProvider {
    static var previews: some View {
        VStack(spacing: 12) {
            TaskCardView(
                task: .preview,
                onTap: {}
            )
            TaskCardView(
                task: .previewBlocked,
                onTap: {}
            )
        }
        .padding()
        .background(Color(.systemGroupedBackground))
    }
}

extension Task {
    static var preview: Task {
        Task(
            id: "test123",
            title: "Implement user authentication flow",
            projectId: "proj1",
            projectName: "My Project",
            slugPrefix: "myproj",
            uniquePrefix: "abc",
            stateId: "doing",
            stateName: "DOING",
            stateColor: "#f59e0b",
            isTerminal: false,
            priority: 4,
            typeId: "feature",
            typeName: "Feature",
            color: .blue,
            parentTaskId: nil,
            parentSlug: nil,
            folderId: "folder1",
            folderPath: "Development",
            created: Date(),
            modified: Date(),
            childCount: 3,
            blockerCount: 0,
            hasUncompletedBlockers: false
        )
    }

    static var previewBlocked: Task {
        Task(
            id: "test456",
            title: "Deploy to production",
            projectId: "proj1",
            projectName: "My Project",
            slugPrefix: "myproj",
            uniquePrefix: "def",
            stateId: "todo",
            stateName: "TODO",
            stateColor: "#3b82f6",
            isTerminal: false,
            priority: 5,
            typeId: nil,
            typeName: nil,
            color: .red,
            parentTaskId: nil,
            parentSlug: nil,
            folderId: "folder1",
            folderPath: nil,
            created: Date(),
            modified: Date(),
            childCount: 0,
            blockerCount: 2,
            hasUncompletedBlockers: true
        )
    }
}
```

- [ ] 🟥 Create TaskCardView component
- [ ] 🟥 Show state indicator (colored dot)
- [ ] 🟥 Show task color bar
- [ ] 🟥 Show slug and title
- [ ] 🟥 Show priority indicator
- [ ] 🟥 Show type badge
- [ ] 🟥 Show child count
- [ ] 🟥 Show blocked indicator
- [ ] 🟥 Create preview provider
- [ ] 🟥 Update plan docs

### 7.3.2: Write XCTest UI Tests

File: `packages/ios/NoteCoveUITests/TaskCardUITests.swift`

```swift
import XCTest

class TaskCardUITests: XCTestCase {
    var app: XCUIApplication!

    override func setUp() {
        super.setUp()
        continueAfterFailure = false
        app = XCUIApplication()
        app.launch()
    }

    func testTaskCardDisplaysCorrectInfo() {
        // Navigate to a folder with tasks
        navigateToTestFolder()

        // Find task card
        let taskCard = app.buttons.matching(identifier: "taskCard-myproj-abc").firstMatch
        XCTAssertTrue(taskCard.waitForExistence(timeout: 5))

        // Verify content
        XCTAssertTrue(taskCard.staticTexts["myproj-abc"].exists)
        XCTAssertTrue(taskCard.staticTexts["Test Task"].exists)
    }

    func testTaskCardShowsBlockedIndicator() {
        navigateToTestFolder()

        let blockedCard = app.buttons.matching(identifier: "taskCard-myproj-blocked").firstMatch
        XCTAssertTrue(blockedCard.waitForExistence(timeout: 5))

        // Check for warning icon
        XCTAssertTrue(blockedCard.images["exclamationmark.triangle.fill"].exists)
    }

    func testTappingTaskCardOpensDetail() {
        navigateToTestFolder()

        let taskCard = app.buttons.matching(identifier: "taskCard-myproj-abc").firstMatch
        taskCard.tap()

        // Verify detail view opens
        XCTAssertTrue(app.navigationBars["Task Detail"].waitForExistence(timeout: 5))
    }
}
```

- [ ] 🟥 Write test for task card display
- [ ] 🟥 Write test for blocked indicator
- [ ] 🟥 Write test for tap to open detail
- [ ] 🟥 Update plan docs

---

## 7.4: iOS Task Detail View

### 7.4.1: Task Detail Component

File: `packages/ios/NoteCove/Views/TaskDetailView.swift`

```swift
import SwiftUI

struct TaskDetailView: View {
    @StateObject private var viewModel: TaskDetailViewModel
    @Environment(\.dismiss) private var dismiss

    init(taskId: String) {
        _viewModel = StateObject(wrappedValue: TaskDetailViewModel(taskId: taskId))
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                // Header
                headerSection

                Divider()

                // Properties
                propertiesSection

                Divider()

                // Relationships
                relationshipsSection

                Divider()

                // Description (TipTap editor)
                descriptionSection

                Divider()

                // Comments
                commentsSection
            }
            .padding()
        }
        .navigationTitle("Task Detail")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .navigationBarTrailing) {
                Menu {
                    Button(action: viewModel.copySlug) {
                        Label("Copy Slug", systemImage: "doc.on.doc")
                    }
                    Button(role: .destructive, action: viewModel.deleteTask) {
                        Label("Delete", systemImage: "trash")
                    }
                } label: {
                    Image(systemName: "ellipsis.circle")
                }
            }
        }
        .task {
            await viewModel.load()
        }
    }

    // MARK: - Sections

    private var headerSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            // Slug with copy button
            HStack {
                Text(viewModel.task?.fullSlug ?? "")
                    .font(.caption)
                    .foregroundColor(.secondary)

                Button(action: viewModel.copySlug) {
                    Image(systemName: "doc.on.doc")
                        .font(.caption)
                }
            }

            // Title
            Text(viewModel.task?.title ?? "Loading...")
                .font(.title2)
                .bold()

            // Timestamps
            if let task = viewModel.task {
                HStack {
                    Label("Created \(task.created.formatted(.relative(presentation: .named)))", systemImage: "calendar")
                    Spacer()
                    Label("Modified \(task.modified.formatted(.relative(presentation: .named)))", systemImage: "clock")
                }
                .font(.caption)
                .foregroundColor(.secondary)
            }
        }
    }

    private var propertiesSection: some View {
        VStack(spacing: 16) {
            // State picker
            PropertyRow(label: "State") {
                Picker("State", selection: $viewModel.selectedStateId) {
                    ForEach(viewModel.states) { state in
                        HStack {
                            Circle()
                                .fill(Color(state.uiColor))
                                .frame(width: 8, height: 8)
                            Text(state.name)
                        }
                        .tag(state.id)
                    }
                }
                .pickerStyle(.menu)
            }

            // Priority picker
            PropertyRow(label: "Priority") {
                Picker("Priority", selection: $viewModel.selectedPriority) {
                    ForEach(1...5, id: \.self) { p in
                        Text("\(p)").tag(p)
                    }
                }
                .pickerStyle(.segmented)
            }

            // Type picker
            PropertyRow(label: "Type") {
                Picker("Type", selection: $viewModel.selectedTypeId) {
                    Text("None").tag(nil as String?)
                    ForEach(viewModel.types) { type in
                        Text(type.name).tag(type.id as String?)
                    }
                }
                .pickerStyle(.menu)
            }

            // Color picker
            PropertyRow(label: "Color") {
                LazyVGrid(columns: Array(repeating: GridItem(.fixed(30)), count: 6)) {
                    ForEach(TaskColor.allCases, id: \.self) { color in
                        Circle()
                            .fill(Color(color.uiColor))
                            .frame(width: 24, height: 24)
                            .overlay(
                                Circle()
                                    .stroke(viewModel.selectedColor == color ? Color.primary : Color.clear, lineWidth: 2)
                            )
                            .onTapGesture {
                                viewModel.selectedColor = color
                            }
                    }
                }
            }

            // Project (read-only)
            PropertyRow(label: "Project") {
                Text(viewModel.task?.projectName ?? "")
                    .foregroundColor(.secondary)
            }
        }
    }

    private var relationshipsSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Relationships")
                .font(.headline)

            // Parent task
            PropertyRow(label: "Parent") {
                if let parentSlug = viewModel.task?.parentSlug {
                    Button(action: { viewModel.navigateToParent() }) {
                        Text(parentSlug)
                            .foregroundColor(.blue)
                    }
                } else {
                    Button("Set parent...") {
                        viewModel.showParentPicker = true
                    }
                }
            }

            // Child tasks
            if let task = viewModel.task, task.childCount > 0 {
                DisclosureGroup("Subtasks (\(task.childCount))") {
                    ForEach(viewModel.childTasks) { child in
                        TaskRowView(task: child)
                    }
                }
            }

            // Blocking tasks
            if let task = viewModel.task, task.blockerCount > 0 {
                DisclosureGroup("Blocked by (\(task.blockerCount))") {
                    ForEach(viewModel.blockingTasks) { blocker in
                        HStack {
                            Image(systemName: blocker.isTerminal ? "checkmark.circle.fill" : "circle")
                                .foregroundColor(blocker.isTerminal ? .green : .orange)
                            TaskRowView(task: blocker)
                        }
                    }
                }
            }

            // Add relationship buttons
            HStack {
                Button("Add Blocker...") {
                    viewModel.showBlockerPicker = true
                }
                .buttonStyle(.bordered)
            }
        }
    }

    private var descriptionSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Description")
                .font(.headline)

            // Embedded TipTap editor (reuse existing note editor)
            NoteEditorView(noteId: viewModel.taskId)
                .frame(minHeight: 200)
        }
    }

    private var commentsSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Comments")
                .font(.headline)

            // Existing comments
            ForEach(viewModel.comments) { comment in
                CommentView(comment: comment)
            }

            // Add comment
            HStack {
                TextField("Add comment...", text: $viewModel.newCommentText)
                    .textFieldStyle(.roundedBorder)

                Button(action: viewModel.addComment) {
                    Image(systemName: "paperplane.fill")
                }
                .disabled(viewModel.newCommentText.isEmpty)
            }
        }
    }
}

struct PropertyRow<Content: View>: View {
    let label: String
    @ViewBuilder let content: Content

    var body: some View {
        HStack {
            Text(label)
                .foregroundColor(.secondary)
            Spacer()
            content
        }
    }
}

struct TaskRowView: View {
    let task: Task

    var body: some View {
        HStack {
            Circle()
                .fill(Color(UIColor(hex: task.stateColor) ?? .gray))
                .frame(width: 8, height: 8)
            Text(task.shortSlug)
                .font(.caption)
                .foregroundColor(.secondary)
            Text(task.title)
                .lineLimit(1)
        }
    }
}
```

- [ ] 🟥 Create TaskDetailView component
- [ ] 🟥 Implement header section (slug, title, timestamps)
- [ ] 🟥 Implement properties section (state, priority, type, color)
- [ ] 🟥 Implement relationships section
- [ ] 🟥 Embed TipTap editor for description
- [ ] 🟥 Implement comments section
- [ ] 🟥 Update plan docs

### 7.4.2: Task Detail ViewModel

File: `packages/ios/NoteCove/ViewModels/TaskDetailViewModel.swift`

```swift
import Foundation
import Combine

@MainActor
class TaskDetailViewModel: ObservableObject {
    let taskId: String

    @Published var task: Task?
    @Published var states: [StateConfig] = []
    @Published var types: [TypeConfig] = []
    @Published var childTasks: [Task] = []
    @Published var blockingTasks: [Task] = []
    @Published var comments: [Comment] = []
    @Published var newCommentText = ""

    @Published var selectedStateId: String = "" {
        didSet { updateState() }
    }
    @Published var selectedPriority: Int = 3 {
        didSet { updatePriority() }
    }
    @Published var selectedTypeId: String? {
        didSet { updateType() }
    }
    @Published var selectedColor: TaskColor? {
        didSet { updateColor() }
    }

    @Published var showParentPicker = false
    @Published var showBlockerPicker = false

    private let bridge: NoteEditorBridge
    private var updateDebouncer: AnyCancellable?

    init(taskId: String, bridge: NoteEditorBridge = .shared) {
        self.taskId = taskId
        self.bridge = bridge
    }

    func load() async {
        // Load task details
        bridge.getTask(taskId) { [weak self] result in
            if case .success(let task) = result {
                self?.task = task
                self?.selectedStateId = task.stateId
                self?.selectedPriority = task.priority
                self?.selectedTypeId = task.typeId
                self?.selectedColor = task.color

                // Load project config
                self?.loadProjectConfig(projectId: task.projectId)
            }
        }

        // Load relationships
        bridge.getChildTasks(taskId) { [weak self] result in
            if case .success(let tasks) = result {
                self?.childTasks = tasks
            }
        }

        bridge.getBlockingTasks(taskId) { [weak self] result in
            if case .success(let tasks) = result {
                self?.blockingTasks = tasks
            }
        }
    }

    private func loadProjectConfig(projectId: String) {
        bridge.getProject(projectId) { [weak self] result in
            if case .success(let project) = result {
                self?.states = project.states
                self?.types = project.types
            }
        }
    }

    func updateState() {
        guard let task = task, selectedStateId != task.stateId else { return }
        bridge.updateTaskState(taskId, stateId: selectedStateId) { _ in }
    }

    func updatePriority() {
        guard let task = task, selectedPriority != task.priority else { return }
        bridge.updateTask(taskId, updates: TaskUpdate(priority: selectedPriority)) { _ in }
    }

    func updateType() {
        guard let task = task, selectedTypeId != task.typeId else { return }
        bridge.updateTask(taskId, updates: TaskUpdate(typeId: selectedTypeId)) { _ in }
    }

    func updateColor() {
        guard let task = task, selectedColor != task.color else { return }
        bridge.updateTask(taskId, updates: TaskUpdate(color: selectedColor)) { _ in }
    }

    func copySlug() {
        guard let task = task else { return }
        UIPasteboard.general.string = task.fullSlug
    }

    func deleteTask() {
        bridge.deleteTask(taskId) { _ in }
    }

    func addComment() {
        guard !newCommentText.isEmpty else { return }
        bridge.addComment(taskId, text: newCommentText) { [weak self] _ in
            self?.newCommentText = ""
            self?.loadComments()
        }
    }

    func navigateToParent() {
        // Handled by navigation coordinator
    }
}
```

- [ ] 🟥 Create TaskDetailViewModel
- [ ] 🟥 Load task and project config
- [ ] 🟥 Handle property updates
- [ ] 🟥 Handle relationship management
- [ ] 🟥 Handle comments
- [ ] 🟥 Update plan docs

### 7.4.3: Write XCTest UI Tests

File: `packages/ios/NoteCoveUITests/TaskDetailUITests.swift`

```swift
import XCTest

class TaskDetailUITests: XCTestCase {
    var app: XCUIApplication!

    override func setUp() {
        super.setUp()
        continueAfterFailure = false
        app = XCUIApplication()
        app.launch()
    }

    func testTaskDetailShowsAllInfo() {
        navigateToTaskDetail()

        // Verify all sections present
        XCTAssertTrue(app.staticTexts["State"].exists)
        XCTAssertTrue(app.staticTexts["Priority"].exists)
        XCTAssertTrue(app.staticTexts["Description"].exists)
        XCTAssertTrue(app.staticTexts["Comments"].exists)
    }

    func testCanChangeTaskState() {
        navigateToTaskDetail()

        // Tap state picker
        app.buttons["State"].tap()

        // Select different state
        app.buttons["DOING"].tap()

        // Verify change
        XCTAssertTrue(app.buttons["DOING"].isSelected)
    }

    func testCanChangePriority() {
        navigateToTaskDetail()

        // Tap priority segment
        app.segmentedControls.firstMatch.buttons["4"].tap()

        // Verify change
        XCTAssertTrue(app.segmentedControls.firstMatch.buttons["4"].isSelected)
    }

    func testCanAddComment() {
        navigateToTaskDetail()

        // Type comment
        let textField = app.textFields["Add comment..."]
        textField.tap()
        textField.typeText("Test comment")

        // Submit
        app.buttons["paperplane.fill"].tap()

        // Verify comment appears
        XCTAssertTrue(app.staticTexts["Test comment"].waitForExistence(timeout: 5))
    }
}
```

- [ ] 🟥 Write test for detail view display
- [ ] 🟥 Write test for state change
- [ ] 🟥 Write test for priority change
- [ ] 🟥 Write test for adding comment
- [ ] 🟥 Update plan docs

---

## 7.5: iOS Folder View Integration

### 7.5.1: Update NoteListView

File: `packages/ios/NoteCove/Views/NoteListView.swift`

Update to support mixed notes and tasks:

```swift
// Add to existing NoteListView

enum ItemFilter: String, CaseIterable {
    case all = "All"
    case notes = "Notes"
    case tasks = "Tasks"
}

enum ItemSort: String, CaseIterable {
    case modified = "Modified"
    case created = "Created"
    case title = "Title"
    case state = "State"
    case priority = "Priority"
}

struct NoteListView: View {
    @StateObject private var viewModel: NoteListViewModel
    @State private var filter: ItemFilter = .all
    @State private var sortBy: ItemSort = .modified

    var body: some View {
        VStack(spacing: 0) {
            // Filter/sort bar
            HStack {
                Picker("Filter", selection: $filter) {
                    ForEach(ItemFilter.allCases, id: \.self) { f in
                        Text(f.rawValue).tag(f)
                    }
                }
                .pickerStyle(.segmented)

                Spacer()

                Menu {
                    ForEach(ItemSort.allCases, id: \.self) { sort in
                        Button(sort.rawValue) {
                            sortBy = sort
                        }
                    }
                } label: {
                    HStack {
                        Text(sortBy.rawValue)
                        Image(systemName: "arrow.up.arrow.down")
                    }
                    .font(.caption)
                }
            }
            .padding(.horizontal)
            .padding(.vertical, 8)

            // Item list
            List {
                ForEach(viewModel.filteredItems(filter: filter, sortBy: sortBy)) { item in
                    switch item {
                    case .note(let note):
                        NoteCardView(note: note) {
                            viewModel.selectNote(note)
                        }
                    case .task(let task):
                        TaskCardView(task: task) {
                            viewModel.selectTask(task)
                        }
                    }
                }
            }
            .listStyle(.plain)
        }
        .navigationTitle(viewModel.folder?.name ?? "Notes")
    }
}

enum FolderItem: Identifiable {
    case note(Note)
    case task(Task)

    var id: String {
        switch self {
        case .note(let n): return "note-\(n.id)"
        case .task(let t): return "task-\(t.id)"
        }
    }
}
```

- [ ] 🟥 Add ItemFilter enum
- [ ] 🟥 Add ItemSort enum
- [ ] 🟥 Update NoteListView for mixed content
- [ ] 🟥 Add filter picker
- [ ] 🟥 Add sort picker
- [ ] 🟥 Create FolderItem enum
- [ ] 🟥 Update plan docs

### 7.5.2: Update NoteListViewModel

```swift
// Add to NoteListViewModel

func filteredItems(filter: ItemFilter, sortBy: ItemSort) -> [FolderItem] {
    var items: [FolderItem] = []

    // Add notes
    if filter == .all || filter == .notes {
        items += notes.map { .note($0) }
    }

    // Add tasks
    if filter == .all || filter == .tasks {
        items += tasks.map { .task($0) }
    }

    // Sort
    return items.sorted { a, b in
        switch sortBy {
        case .modified:
            return a.modified > b.modified
        case .created:
            return a.created > b.created
        case .title:
            return a.title < b.title
        case .state:
            // Tasks first, then by state order
            if case .task(let ta) = a, case .task(let tb) = b {
                return ta.stateId < tb.stateId
            }
            return a.isTask && !b.isTask
        case .priority:
            // Tasks first, then by priority (high to low)
            if case .task(let ta) = a, case .task(let tb) = b {
                return ta.priority > tb.priority
            }
            return a.isTask && !b.isTask
        }
    }
}
```

- [ ] 🟥 Implement filteredItems method
- [ ] 🟥 Support all sort options
- [ ] 🟥 Update plan docs

### 7.5.3: Write XCTest UI Tests

- [ ] 🟥 Write test for filter switching
- [ ] 🟥 Write test for sort changing
- [ ] 🟥 Write test for mixed list display
- [ ] 🟥 Update plan docs

---

## 7.6: iOS Kanban View

### 7.6.1: Kanban Board Component

File: `packages/ios/NoteCove/Views/KanbanBoardView.swift`

```swift
import SwiftUI

struct KanbanBoardView: View {
    @StateObject private var viewModel: KanbanBoardViewModel
    @State private var draggedTask: Task?

    init(projectId: String, boardId: String?) {
        _viewModel = StateObject(wrappedValue: KanbanBoardViewModel(
            projectId: projectId,
            boardId: boardId
        ))
    }

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(alignment: .top, spacing: 16) {
                ForEach(viewModel.columns) { column in
                    KanbanColumnView(
                        column: column,
                        tasks: viewModel.tasksForColumn(column.id),
                        draggedTask: $draggedTask,
                        onDrop: { task in
                            viewModel.moveTask(task, toColumn: column)
                        },
                        onTaskTap: { task in
                            viewModel.selectedTask = task
                        }
                    )
                }
            }
            .padding()
        }
        .background(Color(.systemGroupedBackground))
        .navigationTitle(viewModel.board?.name ?? "Kanban")
        .toolbar {
            ToolbarItem(placement: .navigationBarTrailing) {
                Menu {
                    ForEach(viewModel.boards) { board in
                        Button(board.name) {
                            viewModel.selectBoard(board.id)
                        }
                    }
                    Divider()
                    Button("Configure Board...") {
                        viewModel.showBoardConfig = true
                    }
                } label: {
                    Image(systemName: "square.grid.3x2")
                }
            }
        }
        .sheet(item: $viewModel.selectedTask) { task in
            NavigationStack {
                TaskDetailView(taskId: task.id)
            }
        }
        .task {
            await viewModel.load()
        }
    }
}

struct KanbanColumnView: View {
    let column: KanbanColumn
    let tasks: [Task]
    @Binding var draggedTask: Task?
    let onDrop: (Task) -> Void
    let onTaskTap: (Task) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            // Header
            HStack {
                Circle()
                    .fill(Color(UIColor(hex: column.color) ?? .gray))
                    .frame(width: 12, height: 12)

                Text(column.name)
                    .font(.headline)

                Spacer()

                Text("\(tasks.count)")
                    .font(.caption)
                    .foregroundColor(.secondary)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(Color.secondary.opacity(0.2))
                    .cornerRadius(8)
            }
            .padding(.horizontal)

            // Tasks
            ScrollView {
                LazyVStack(spacing: 8) {
                    ForEach(tasks) { task in
                        KanbanTaskCard(task: task)
                            .onTapGesture {
                                onTaskTap(task)
                            }
                            .onDrag {
                                self.draggedTask = task
                                return NSItemProvider(object: task.id as NSString)
                            }
                    }
                }
                .padding(.horizontal)
            }
        }
        .frame(width: 280)
        .background(Color(.secondarySystemGroupedBackground))
        .cornerRadius(12)
        .onDrop(of: [.text], isTargeted: nil) { providers in
            guard let task = draggedTask else { return false }
            onDrop(task)
            draggedTask = nil
            return true
        }
    }
}

struct KanbanTaskCard: View {
    let task: Task

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            // Color bar
            if let color = task.color {
                Rectangle()
                    .fill(Color(color.uiColor))
                    .frame(height: 4)
                    .cornerRadius(2)
            }

            // Content
            VStack(alignment: .leading, spacing: 4) {
                Text(task.shortSlug)
                    .font(.caption)
                    .foregroundColor(.secondary)

                Text(task.title)
                    .font(.subheadline)
                    .lineLimit(3)

                HStack {
                    PriorityIndicator(priority: task.priority)

                    Spacer()

                    if task.hasUncompletedBlockers {
                        Image(systemName: "exclamationmark.triangle.fill")
                            .font(.caption)
                            .foregroundColor(.orange)
                    }

                    if task.childCount > 0 {
                        HStack(spacing: 2) {
                            Image(systemName: "square.stack")
                            Text("\(task.childCount)")
                        }
                        .font(.caption)
                        .foregroundColor(.secondary)
                    }
                }
            }
            .padding(12)
        }
        .background(Color(.systemBackground))
        .cornerRadius(8)
        .shadow(color: .black.opacity(0.05), radius: 2, y: 1)
    }
}
```

- [ ] 🟥 Create KanbanBoardView component
- [ ] 🟥 Create KanbanColumnView component
- [ ] 🟥 Create KanbanTaskCard component
- [ ] 🟥 Implement horizontal scrolling
- [ ] 🟥 Implement drag and drop
- [ ] 🟥 Update plan docs

### 7.6.2: Kanban ViewModel

File: `packages/ios/NoteCove/ViewModels/KanbanBoardViewModel.swift`

```swift
import Foundation

@MainActor
class KanbanBoardViewModel: ObservableObject {
    let projectId: String
    private var boardId: String?

    @Published var board: KanbanBoard?
    @Published var boards: [KanbanBoard] = []
    @Published var columns: [KanbanColumn] = []
    @Published var tasks: [Task] = []
    @Published var selectedTask: Task?
    @Published var showBoardConfig = false

    private let bridge: NoteEditorBridge

    init(projectId: String, boardId: String?, bridge: NoteEditorBridge = .shared) {
        self.projectId = projectId
        self.boardId = boardId
        self.bridge = bridge
    }

    func load() async {
        // Load boards for project
        bridge.getKanbanBoards(projectId: projectId) { [weak self] result in
            if case .success(let boards) = result {
                self?.boards = boards

                // Select first board if none specified
                if self?.boardId == nil, let first = boards.first {
                    self?.selectBoard(first.id)
                } else if let id = self?.boardId {
                    self?.selectBoard(id)
                }
            }
        }
    }

    func selectBoard(_ id: String) {
        boardId = id
        board = boards.first { $0.id == id }

        if let board = board {
            columns = board.columns
            loadTasks()
        }
    }

    func loadTasks() {
        bridge.listTasks(filter: TaskFilter(projectId: projectId)) { [weak self] result in
            if case .success(let tasks) = result {
                self?.tasks = tasks
            }
        }
    }

    func tasksForColumn(_ columnId: String) -> [Task] {
        guard let column = columns.first(where: { $0.id == columnId }) else {
            return []
        }

        if let stateId = column.stateId {
            // State-based column
            return tasks.filter { $0.stateId == stateId }
        } else {
            // Custom filter column (implement filter evaluation)
            return []
        }
    }

    func moveTask(_ task: Task, toColumn column: KanbanColumn) {
        if let stateId = column.stateId {
            bridge.updateTaskState(task.id, stateId: stateId) { [weak self] _ in
                self?.loadTasks()
            }
        }
    }
}

struct KanbanBoard: Identifiable, Codable {
    let id: String
    let name: String
    let projectId: String
    let boardType: BoardType
    let columns: [KanbanColumn]

    enum BoardType: String, Codable {
        case stateBased = "state-based"
        case custom = "custom"
    }
}

struct KanbanColumn: Identifiable, Codable {
    let id: String
    let name: String
    let color: String
    let order: Int
    let stateId: String?  // For state-based boards
    let filter: String?   // JSON filter for custom boards
}
```

- [ ] 🟥 Create KanbanBoardViewModel
- [ ] 🟥 Implement board loading
- [ ] 🟥 Implement task filtering by column
- [ ] 🟥 Implement drag-drop state change
- [ ] 🟥 Update plan docs

### 7.6.3: Write XCTest UI Tests

- [ ] 🟥 Write test for kanban board display
- [ ] 🟥 Write test for column task counts
- [ ] 🟥 Write test for drag and drop
- [ ] 🟥 Write test for board switching
- [ ] 🟥 Update plan docs

---

## 7.7: iOS Project Management

### 7.7.1: Project List View

File: `packages/ios/NoteCove/Views/ProjectListView.swift`

```swift
import SwiftUI

struct ProjectListView: View {
    @StateObject private var viewModel = ProjectListViewModel()
    @State private var showCreateProject = false

    var body: some View {
        List {
            ForEach(viewModel.projects) { project in
                NavigationLink(value: project) {
                    ProjectRowView(project: project)
                }
            }
        }
        .navigationTitle("Projects")
        .toolbar {
            ToolbarItem(placement: .navigationBarTrailing) {
                Button {
                    showCreateProject = true
                } label: {
                    Image(systemName: "plus")
                }
            }
        }
        .sheet(isPresented: $showCreateProject) {
            CreateProjectView { project in
                viewModel.load()
            }
        }
        .navigationDestination(for: Project.self) { project in
            ProjectDetailView(project: project)
        }
        .task {
            await viewModel.load()
        }
    }
}

struct ProjectRowView: View {
    let project: Project

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(project.name)
                    .font(.headline)

                if project.deleted {
                    Text("Archived")
                        .font(.caption)
                        .foregroundColor(.secondary)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(Color.secondary.opacity(0.2))
                        .cornerRadius(4)
                }
            }

            Text(project.slugPrefix)
                .font(.caption)
                .foregroundColor(.secondary)

            HStack {
                Text("\(project.taskCount) tasks")
                    .font(.caption2)
                    .foregroundColor(.secondary)

                Spacer()

                // State preview
                HStack(spacing: 4) {
                    ForEach(project.states.prefix(3)) { state in
                        Circle()
                            .fill(Color(state.uiColor))
                            .frame(width: 8, height: 8)
                    }
                }
            }
        }
        .padding(.vertical, 4)
    }
}
```

- [ ] 🟥 Create ProjectListView
- [ ] 🟥 Create ProjectRowView
- [ ] 🟥 Show archived indicator
- [ ] 🟥 Update plan docs

### 7.7.2: Project Detail/Settings View

File: `packages/ios/NoteCove/Views/ProjectDetailView.swift`

```swift
import SwiftUI

struct ProjectDetailView: View {
    @StateObject private var viewModel: ProjectDetailViewModel
    @State private var showEditName = false
    @State private var showStateEditor = false
    @State private var showTypeEditor = false

    init(project: Project) {
        _viewModel = StateObject(wrappedValue: ProjectDetailViewModel(project: project))
    }

    var body: some View {
        List {
            Section("General") {
                // Name
                HStack {
                    Text("Name")
                    Spacer()
                    Text(viewModel.project.name)
                        .foregroundColor(.secondary)
                }
                .onTapGesture { showEditName = true }

                // Slug (read-only)
                HStack {
                    Text("Slug Prefix")
                    Spacer()
                    Text(viewModel.project.slugPrefix)
                        .foregroundColor(.secondary)
                }

                // Default folder
                NavigationLink {
                    FolderPickerView(selectedId: $viewModel.defaultFolderId)
                } label: {
                    HStack {
                        Text("Default Folder")
                        Spacer()
                        Text(viewModel.defaultFolderName)
                            .foregroundColor(.secondary)
                    }
                }
            }

            Section("States") {
                ForEach(viewModel.project.states) { state in
                    HStack {
                        Circle()
                            .fill(Color(state.uiColor))
                            .frame(width: 12, height: 12)
                        Text(state.name)
                        Spacer()
                        if state.isTerminal {
                            Text("Terminal")
                                .font(.caption)
                                .foregroundColor(.secondary)
                        }
                    }
                }

                Button("Configure States...") {
                    showStateEditor = true
                }
            }

            Section("Types") {
                ForEach(viewModel.project.types) { type in
                    Text(type.name)
                }

                Button("Configure Types...") {
                    showTypeEditor = true
                }
            }

            Section {
                if viewModel.project.deleted {
                    Button("Restore Project") {
                        viewModel.restoreProject()
                    }
                } else {
                    Button("Archive Project", role: .destructive) {
                        viewModel.archiveProject()
                    }
                }
            }
        }
        .navigationTitle(viewModel.project.name)
        .sheet(isPresented: $showEditName) {
            EditProjectNameView(name: viewModel.project.name) { newName in
                viewModel.updateName(newName)
            }
        }
        .sheet(isPresented: $showStateEditor) {
            StateEditorView(states: viewModel.project.states) { states in
                viewModel.updateStates(states)
            }
        }
        .sheet(isPresented: $showTypeEditor) {
            TypeEditorView(types: viewModel.project.types) { types in
                viewModel.updateTypes(types)
            }
        }
    }
}
```

- [ ] 🟥 Create ProjectDetailView
- [ ] 🟥 Show project info
- [ ] 🟥 State configuration UI
- [ ] 🟥 Type configuration UI
- [ ] 🟥 Archive/restore functionality
- [ ] 🟥 Update plan docs

### 7.7.3: Create Project Flow

File: `packages/ios/NoteCove/Views/CreateProjectView.swift`

```swift
import SwiftUI

struct CreateProjectView: View {
    @Environment(\.dismiss) private var dismiss
    @StateObject private var viewModel = CreateProjectViewModel()
    let onCreated: (Project) -> Void

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Project Name", text: $viewModel.name)

                    TextField("Slug Prefix", text: $viewModel.slugPrefix)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()

                    if let error = viewModel.slugError {
                        Text(error)
                            .font(.caption)
                            .foregroundColor(.red)
                    }
                }

                Section("Default Folder") {
                    NavigationLink {
                        FolderPickerView(selectedId: $viewModel.defaultFolderId)
                    } label: {
                        Text(viewModel.defaultFolderName)
                    }
                }
            }
            .navigationTitle("New Project")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Create") {
                        viewModel.create { project in
                            onCreated(project)
                            dismiss()
                        }
                    }
                    .disabled(!viewModel.isValid)
                }
            }
        }
    }
}
```

- [ ] 🟥 Create CreateProjectView
- [ ] 🟥 Validate slug prefix (lowercase, max 10, no hyphens)
- [ ] 🟥 Folder picker for default folder
- [ ] 🟥 Update plan docs

### 7.7.4: Write XCTest UI Tests

- [ ] 🟥 Write test for project list display
- [ ] 🟥 Write test for create project flow
- [ ] 🟥 Write test for state configuration
- [ ] 🟥 Write test for archive/restore
- [ ] 🟥 Update plan docs

---

## File Summary

New Swift files in `packages/ios/NoteCove/`:

**Models:**

- `Models/Task.swift`
- `Models/Project.swift`

**Views:**

- `Views/TaskCardView.swift`
- `Views/TaskDetailView.swift`
- `Views/KanbanBoardView.swift`
- `Views/ProjectListView.swift`
- `Views/ProjectDetailView.swift`
- `Views/CreateProjectView.swift`
- `Views/StateEditorView.swift`
- `Views/TypeEditorView.swift`

**ViewModels:**

- `ViewModels/TaskDetailViewModel.swift`
- `ViewModels/KanbanBoardViewModel.swift`
- `ViewModels/ProjectDetailViewModel.swift`
- `ViewModels/CreateProjectViewModel.swift`

**Storage:**

- Updates to `Storage/NoteEditorBridge.swift`

**Tests:**

- `NoteCoveTests/TaskBridgeTests.swift`
- `NoteCoveTests/TaskModelTests.swift`
- `NoteCoveUITests/TaskCardUITests.swift`
- `NoteCoveUITests/TaskDetailUITests.swift`
- `NoteCoveUITests/KanbanUITests.swift`
- `NoteCoveUITests/ProjectUITests.swift`

---

## Completion Checklist

- [ ] All bridge methods implemented
- [ ] All Swift models defined
- [ ] All views implemented
- [ ] Drag-and-drop working
- [ ] All unit tests pass
- [ ] All UI tests pass
- [ ] Sync works correctly
- [ ] PLAN.md updated with progress
