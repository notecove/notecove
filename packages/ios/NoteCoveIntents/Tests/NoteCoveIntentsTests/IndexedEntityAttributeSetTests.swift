import XCTest
import AppIntents
import CoreSpotlight
@testable import NoteCoveIntents

/// RED: NoteEntity/FolderEntity/TaskEntity/ProjectEntity don't conform to IndexedEntity yet.
/// These tests fail to compile until that conformance (and attributeSet) is added.
final class IndexedEntityAttributeSetTests: XCTestCase {
    func testNoteEntityAttributeSetUsesTitle() {
        let entity = NoteEntity(id: "note1", title: "Grocery list", folderId: nil, storageDirectoryId: "sd1")
        let attributeSet: CSSearchableItemAttributeSet = entity.attributeSet
        XCTAssertEqual(attributeSet.title, "Grocery list")
    }

    func testNoteEntityAttributeSetFallsBackToIdForEmptyTitle() {
        let entity = NoteEntity(id: "note1", title: "", folderId: nil, storageDirectoryId: "sd1")
        let attributeSet: CSSearchableItemAttributeSet = entity.attributeSet
        XCTAssertEqual(attributeSet.title, "note1")
    }

    func testFolderEntityAttributeSetUsesName() {
        let entity = FolderEntity(id: "folder1", name: "Recipes", storageDirectoryId: "sd1")
        let attributeSet: CSSearchableItemAttributeSet = entity.attributeSet
        XCTAssertEqual(attributeSet.title, "Recipes")
    }

    func testTaskEntityAttributeSetUsesTitle() {
        let entity = TaskEntity(id: "task1", title: "Buy milk", projectId: "proj1", stateId: "todo", storageDirectoryId: "sd1")
        let attributeSet: CSSearchableItemAttributeSet = entity.attributeSet
        XCTAssertEqual(attributeSet.title, "Buy milk")
    }

    func testProjectEntityAttributeSetUsesName() {
        let entity = ProjectEntity(id: "proj1", name: "Home Renovation", slugPrefix: "HOME")
        let attributeSet: CSSearchableItemAttributeSet = entity.attributeSet
        XCTAssertEqual(attributeSet.title, "Home Renovation")
    }

    func testEntitiesConformToIndexedEntity() {
        XCTAssertTrue((NoteEntity.self as Any) is any IndexedEntity.Type)
        XCTAssertTrue((FolderEntity.self as Any) is any IndexedEntity.Type)
        XCTAssertTrue((TaskEntity.self as Any) is any IndexedEntity.Type)
        XCTAssertTrue((ProjectEntity.self as Any) is any IndexedEntity.Type)
    }
}
