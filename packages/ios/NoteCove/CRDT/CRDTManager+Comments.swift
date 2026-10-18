import Foundation

// MARK: - Comment Operations
extension CRDTManager {
    /// Generate a unique comment ID
    /// - Returns: A unique ID string for comments, threads, replies, or reactions
    func generateCommentId() throws -> String {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let idResult = bridge.invokeMethod("generateCommentId", withArguments: []),
              let newId = idResult.toString(), !newId.isEmpty else {
            throw CRDTError.javaScriptError("Failed to generate comment ID")
        }

        return newId
    }

    /// Get all comment threads for a note
    /// - Parameter noteId: The note ID (note must be open)
    /// - Returns: Array of comment threads
    func getCommentThreads(noteId: String) throws -> [CommentThread] {
        guard isInitialized, let bridge = bridge else {
            print("[CRDTManager] getCommentThreads: bridge not initialized")
            throw CRDTError.bridgeNotInitialized
        }

        // First check if note is open
        if let isOpenResult = bridge.invokeMethod("isNoteOpen", withArguments: [noteId]),
           isOpenResult.toBool() == false {
            print("[CRDTManager] getCommentThreads: note \(noteId) is not open in bridge")
            throw CRDTError.noteNotOpen(noteId)
        }

        guard let result = bridge.invokeMethod("getCommentThreads", withArguments: [noteId]) else {
            print("[CRDTManager] getCommentThreads: invokeMethod returned nil for note \(noteId)")
            throw CRDTError.noteNotOpen(noteId)
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            print("[CRDTManager] getCommentThreads: JS exception: \(message)")
            throw CRDTError.javaScriptError(message)
        }

        guard result.isArray, let array = result.toArray() else {
            print("[CRDTManager] getCommentThreads: result is not array for note \(noteId), result: \(result)")
            return []
        }

        print("[CRDTManager] getCommentThreads: got \(array.count) raw threads for note \(noteId)")
        let threads = array.compactMap { parseCommentThread($0) }
        print("[CRDTManager] getCommentThreads: parsed \(threads.count) threads for note \(noteId)")
        return threads
    }

    /// Get all replies for a comment thread
    /// - Parameters:
    ///   - noteId: The note ID (note must be open)
    ///   - threadId: The thread ID
    /// - Returns: Array of comment replies
    func getCommentReplies(noteId: String, threadId: String) throws -> [CommentReply] {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let result = bridge.invokeMethod("getCommentReplies", withArguments: [noteId, threadId]) else {
            throw CRDTError.noteNotOpen(noteId)
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(message)
        }

        guard result.isArray, let array = result.toArray() else {
            return []
        }

        return array.compactMap { parseCommentReply($0) }
    }

    /// Get all reactions for a comment thread
    /// - Parameters:
    ///   - noteId: The note ID (note must be open)
    ///   - threadId: The thread ID
    /// - Returns: Array of comment reactions
    func getCommentReactions(noteId: String, threadId: String) throws -> [CommentReaction] {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let result = bridge.invokeMethod("getCommentReactions", withArguments: [noteId, threadId]) else {
            throw CRDTError.noteNotOpen(noteId)
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(message)
        }

        guard result.isArray, let array = result.toArray() else {
            return []
        }

        return array.compactMap { parseCommentReaction($0) }
    }

    /// Add a new comment thread to a note or task
    /// - Parameters:
    ///   - noteId: The note/task ID (must be open)
    ///   - thread: The thread input data
    ///   - itemType: "note" or "task" — determines save routing
    /// - Returns: The new thread ID
    func addCommentThread(noteId: String, thread: CommentThreadInput, itemType: String = "note", sdId: String) async throws -> String {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        let now = Date()
        let timestamp = Int(now.timeIntervalSince1970 * 1000)

        var threadDict: [String: Any] = [
            "noteId": thread.noteId,
            "anchorStartBase64": thread.anchorStartBase64,
            "anchorEndBase64": thread.anchorEndBase64,
            "originalText": thread.originalText,
            "authorId": thread.authorId,
            "authorName": thread.authorName,
            "authorHandle": thread.authorHandle,
            "content": thread.content,
            "created": timestamp,
            "modified": timestamp,
            "resolved": false
        ]
        if let contentJson = thread.contentJson {
            threadDict["contentJson"] = contentJson
        }

        guard let result = bridge.invokeMethod("addCommentThread", withArguments: [noteId, threadDict]),
              let dict = result.toDictionary() as? [String: Any],
              let threadId = dict["threadId"] as? String,
              let updateBase64 = dict["updateBase64"] as? String else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to add comment thread")
        }

        // Persist the update to the correct directory
        if itemType == "task" {
            try await saveTaskUpdate(taskId: noteId, updateBase64: updateBase64, sdId: sdId)
        } else {
            try await saveNoteUpdate(noteId: noteId, updateBase64: updateBase64, sdId: sdId)
        }

        return threadId
    }

    /// Update a comment thread
    /// - Parameters:
    ///   - noteId: The note/task ID (must be open)
    ///   - threadId: The thread ID
    ///   - updates: The fields to update
    ///   - itemType: "note" or "task" — determines save routing
    func updateCommentThread(noteId: String, threadId: String, updates: CommentThreadUpdate, itemType: String = "note", sdId: String) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        var updatesDict: [String: Any] = [:]
        if let content = updates.content {
            updatesDict["content"] = content
        }
        if let contentJson = updates.contentJson {
            updatesDict["contentJson"] = contentJson
        }
        if let resolved = updates.resolved {
            updatesDict["resolved"] = resolved
        }
        if let resolvedBy = updates.resolvedBy {
            updatesDict["resolvedBy"] = resolvedBy
        }
        if let resolvedAt = updates.resolvedAt {
            updatesDict["resolvedAt"] = Int(resolvedAt.timeIntervalSince1970 * 1000)
        }

        guard let result = bridge.invokeMethod("updateCommentThread", withArguments: [noteId, threadId, updatesDict]),
              let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to update comment thread")
        }

        // Persist the update to the correct directory
        if itemType == "task" {
            try await saveTaskUpdate(taskId: noteId, updateBase64: updateBase64, sdId: sdId)
        } else {
            try await saveNoteUpdate(noteId: noteId, updateBase64: updateBase64, sdId: sdId)
        }
    }

    /// Delete a comment thread
    /// - Parameters:
    ///   - noteId: The note/task ID (must be open)
    ///   - threadId: The thread ID
    ///   - itemType: "note" or "task" — determines save routing
    func deleteCommentThread(noteId: String, threadId: String, itemType: String = "note", sdId: String) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let result = bridge.invokeMethod("deleteCommentThread", withArguments: [noteId, threadId]),
              let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to delete comment thread")
        }

        // Persist the update to the correct directory
        if itemType == "task" {
            try await saveTaskUpdate(taskId: noteId, updateBase64: updateBase64, sdId: sdId)
        } else {
            try await saveNoteUpdate(noteId: noteId, updateBase64: updateBase64, sdId: sdId)
        }
    }

    /// Add a reply to a comment thread
    /// - Parameters:
    ///   - noteId: The note/task ID (must be open)
    ///   - threadId: The thread ID
    ///   - reply: The reply input data
    ///   - itemType: "note" or "task" — determines save routing
    /// - Returns: The new reply ID
    func addCommentReply(noteId: String, threadId: String, reply: CommentReplyInput, itemType: String = "note", sdId: String) async throws -> String {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        let now = Date()
        let timestamp = Int(now.timeIntervalSince1970 * 1000)

        var replyDict: [String: Any] = [
            "authorId": reply.authorId,
            "authorName": reply.authorName,
            "authorHandle": reply.authorHandle,
            "content": reply.content,
            "created": timestamp,
            "modified": timestamp
        ]
        if let contentJson = reply.contentJson {
            replyDict["contentJson"] = contentJson
        }

        guard let result = bridge.invokeMethod("addCommentReply", withArguments: [noteId, threadId, replyDict]),
              let dict = result.toDictionary() as? [String: Any],
              let replyId = dict["replyId"] as? String,
              let updateBase64 = dict["updateBase64"] as? String else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to add comment reply")
        }

        // Persist the update to the correct directory
        if itemType == "task" {
            try await saveTaskUpdate(taskId: noteId, updateBase64: updateBase64, sdId: sdId)
        } else {
            try await saveNoteUpdate(noteId: noteId, updateBase64: updateBase64, sdId: sdId)
        }

        return replyId
    }

    /// Update a comment reply
    /// - Parameters:
    ///   - noteId: The note/task ID (must be open)
    ///   - threadId: The thread ID
    ///   - replyId: The reply ID
    ///   - content: The new legacy content
    ///   - contentJson: New ProseMirror JSON (rich-text comments)
    ///   - itemType: "note" or "task" — determines save routing
    func updateCommentReply(noteId: String, threadId: String, replyId: String, content: String, contentJson: String? = nil, itemType: String = "note", sdId: String) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let result = bridge.invokeMethod("updateCommentReply", withArguments: contentJson.map { [noteId, threadId, replyId, content, $0] } ?? [noteId, threadId, replyId, content]),
              let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to update comment reply")
        }

        // Persist the update to the correct directory
        if itemType == "task" {
            try await saveTaskUpdate(taskId: noteId, updateBase64: updateBase64, sdId: sdId)
        } else {
            try await saveNoteUpdate(noteId: noteId, updateBase64: updateBase64, sdId: sdId)
        }
    }

    /// Delete a comment reply
    /// - Parameters:
    ///   - noteId: The note/task ID (must be open)
    ///   - threadId: The thread ID
    ///   - replyId: The reply ID
    ///   - itemType: "note" or "task" — determines save routing
    func deleteCommentReply(noteId: String, threadId: String, replyId: String, itemType: String = "note", sdId: String) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let result = bridge.invokeMethod("deleteCommentReply", withArguments: [noteId, threadId, replyId]),
              let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to delete comment reply")
        }

        // Persist the update to the correct directory
        if itemType == "task" {
            try await saveTaskUpdate(taskId: noteId, updateBase64: updateBase64, sdId: sdId)
        } else {
            try await saveNoteUpdate(noteId: noteId, updateBase64: updateBase64, sdId: sdId)
        }
    }

    /// Add a reaction to a comment thread or reply
    /// - Parameters:
    ///   - noteId: The note/task ID (must be open)
    ///   - reaction: The reaction input data
    ///   - itemType: "note" or "task" — determines save routing
    /// - Returns: The new reaction ID
    func addCommentReaction(noteId: String, reaction: CommentReactionInput, itemType: String = "note", sdId: String) async throws -> String {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        let now = Date()
        let timestamp = Int(now.timeIntervalSince1970 * 1000)

        let reactionDict: [String: Any] = [
            "targetType": reaction.targetType.rawValue,
            "targetId": reaction.targetId,
            "emoji": reaction.emoji,
            "authorId": reaction.authorId,
            "authorName": reaction.authorName,
            "created": timestamp
        ]

        guard let result = bridge.invokeMethod("addCommentReaction", withArguments: [noteId, reactionDict]),
              let dict = result.toDictionary() as? [String: Any],
              let reactionId = dict["reactionId"] as? String,
              let updateBase64 = dict["updateBase64"] as? String else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to add comment reaction")
        }

        // Persist the update to the correct directory
        if itemType == "task" {
            try await saveTaskUpdate(taskId: noteId, updateBase64: updateBase64, sdId: sdId)
        } else {
            try await saveNoteUpdate(noteId: noteId, updateBase64: updateBase64, sdId: sdId)
        }

        return reactionId
    }

    /// Remove a reaction from a comment
    /// - Parameters:
    ///   - noteId: The note/task ID (must be open)
    ///   - threadId: The thread ID containing the reaction
    ///   - reactionId: The reaction ID
    ///   - itemType: "note" or "task" — determines save routing
    func removeCommentReaction(noteId: String, threadId: String, reactionId: String, itemType: String = "note", sdId: String) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let result = bridge.invokeMethod("removeCommentReaction", withArguments: [noteId, threadId, reactionId]),
              let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to remove comment reaction")
        }

        // Persist the update to the correct directory
        if itemType == "task" {
            try await saveTaskUpdate(taskId: noteId, updateBase64: updateBase64, sdId: sdId)
        } else {
            try await saveNoteUpdate(noteId: noteId, updateBase64: updateBase64, sdId: sdId)
        }
    }

    // MARK: - Comment DB Sync

    /// Extract all comment threads and replies from an open CRDT doc and write-through to DB.
    /// Called during sync/snapshot paths while the doc is already loaded (no extra replay cost).
    /// Internal: used during sync only, not from Views (see ADR/architecture/data-flow.md)
    func syncCommentsToDatabase(noteId: String) {
        // Phase 1: Extract data from JS bridge (CRDT actor)
        struct ThreadData {
            let record: CommentThreadRecord
            let replyRecords: [CommentReplyRecord]
        }
        var threadData: [ThreadData] = []
        do {
            let threads = try getCommentThreads(noteId: noteId)
            for thread in threads {
                let record = CommentThreadRecord(
                    id: thread.id,
                    noteId: thread.noteId,
                    anchorStart: Data(base64Encoded: thread.anchorStartBase64) ?? Data(),
                    anchorEnd: Data(base64Encoded: thread.anchorEndBase64) ?? Data(),
                    originalText: thread.originalText,
                    authorId: thread.authorId,
                    authorName: thread.authorName,
                    authorHandle: thread.authorHandle,
                    content: thread.content,
                    contentJson: thread.contentJson,
                    created: Int64(thread.created.timeIntervalSince1970 * 1000),
                    modified: Int64(thread.modified.timeIntervalSince1970 * 1000),
                    resolved: thread.resolved,
                    resolvedBy: thread.resolvedBy,
                    resolvedAt: thread.resolvedAt.map { Int64($0.timeIntervalSince1970 * 1000) }
                )
                let replies = try getCommentReplies(noteId: noteId, threadId: thread.id)
                let replyRecords = replies.map { reply in
                    CommentReplyRecord(
                        id: reply.id,
                        threadId: reply.threadId,
                        authorId: reply.authorId,
                        authorName: reply.authorName,
                        authorHandle: reply.authorHandle,
                        content: reply.content,
                        contentJson: reply.contentJson,
                        created: Int64(reply.created.timeIntervalSince1970 * 1000),
                        modified: Int64(reply.modified.timeIntervalSince1970 * 1000)
                    )
                }
                threadData.append(ThreadData(record: record, replyRecords: replyRecords))
            }
        } catch {
            print("[CRDTManager] syncCommentsToDatabase: failed extracting for \(noteId): \(error)")
            return
        }

        // Phase 2: Write to DB on MainActor
        let capturedNoteId = noteId
        let capturedThreadData = threadData
        Task { @MainActor in
            let dbManager = DatabaseManager.shared
            do {
                try dbManager.deleteCommentThreadsForNote(noteId: capturedNoteId)
                for td in capturedThreadData {
                    try dbManager.upsertCommentThread(td.record)
                    try dbManager.deleteCommentRepliesForThread(threadId: td.record.id)
                    for replyRecord in td.replyRecords {
                        try dbManager.upsertCommentReply(replyRecord)
                    }
                }
            } catch {
                print("[CRDTManager] syncCommentsToDatabase: failed writing for \(capturedNoteId): \(error)")
            }
        }
    }

    /// Convert a CommentThread (CRDT type) to a CommentThreadRecord (DB type)
    static func threadToRecord(_ thread: CommentThread) -> CommentThreadRecord {
        CommentThreadRecord(
            id: thread.id,
            noteId: thread.noteId,
            anchorStart: Data(base64Encoded: thread.anchorStartBase64) ?? Data(),
            anchorEnd: Data(base64Encoded: thread.anchorEndBase64) ?? Data(),
            originalText: thread.originalText,
            authorId: thread.authorId,
            authorName: thread.authorName,
            authorHandle: thread.authorHandle,
            content: thread.content,
            contentJson: thread.contentJson,
            created: Int64(thread.created.timeIntervalSince1970 * 1000),
            modified: Int64(thread.modified.timeIntervalSince1970 * 1000),
            resolved: thread.resolved,
            resolvedBy: thread.resolvedBy,
            resolvedAt: thread.resolvedAt.map { Int64($0.timeIntervalSince1970 * 1000) }
        )
    }

    /// Convert a CommentReply (CRDT type) to a CommentReplyRecord (DB type)
    static func replyToRecord(_ reply: CommentReply) -> CommentReplyRecord {
        CommentReplyRecord(
            id: reply.id,
            threadId: reply.threadId,
            authorId: reply.authorId,
            authorName: reply.authorName,
            authorHandle: reply.authorHandle,
            content: reply.content,
            contentJson: reply.contentJson,
            created: Int64(reply.created.timeIntervalSince1970 * 1000),
            modified: Int64(reply.modified.timeIntervalSince1970 * 1000)
        )
    }

    /// Convert a CommentThreadRecord (DB type) to a CommentThread (CRDT/view type)
    static func recordToThread(_ record: CommentThreadRecord) -> CommentThread {
        CommentThread(
            id: record.id,
            noteId: record.noteId,
            anchorStartBase64: record.anchorStart.base64EncodedString(),
            anchorEndBase64: record.anchorEnd.base64EncodedString(),
            originalText: record.originalText,
            authorId: record.authorId,
            authorName: record.authorName,
            authorHandle: record.authorHandle,
            content: record.content,
            contentJson: record.contentJson,
            created: Date(timeIntervalSince1970: Double(record.created) / 1000),
            modified: Date(timeIntervalSince1970: Double(record.modified) / 1000),
            resolved: record.resolved,
            resolvedBy: record.resolvedBy,
            resolvedAt: record.resolvedAt.map { Date(timeIntervalSince1970: Double($0) / 1000) }
        )
    }

    /// Convert a CommentReplyRecord (DB type) to a CommentReply (CRDT/view type)
    static func recordToReply(_ record: CommentReplyRecord) -> CommentReply {
        CommentReply(
            id: record.id,
            threadId: record.threadId,
            authorId: record.authorId,
            authorName: record.authorName,
            authorHandle: record.authorHandle,
            content: record.content,
            contentJson: record.contentJson,
            created: Date(timeIntervalSince1970: Double(record.created) / 1000),
            modified: Date(timeIntervalSince1970: Double(record.modified) / 1000)
        )
    }

    // MARK: - Comment Parsing Helpers

    /// Parse a JavaScript object into a CommentThread
    func parseCommentThread(_ item: Any) -> CommentThread? {
        guard let dict = item as? [String: Any],
              let id = dict["id"] as? String,
              let noteId = dict["noteId"] as? String,
              let anchorStartBase64 = dict["anchorStartBase64"] as? String,
              let anchorEndBase64 = dict["anchorEndBase64"] as? String,
              let originalText = dict["originalText"] as? String,
              let authorId = dict["authorId"] as? String,
              let authorName = dict["authorName"] as? String,
              let authorHandle = dict["authorHandle"] as? String,
              let content = dict["content"] as? String,
              let created = dict["created"] as? Double,
              let modified = dict["modified"] as? Double,
              let resolved = dict["resolved"] as? Bool else {
            // Log when parsing fails to help debug
            if let dict = item as? [String: Any] {
                print("[CRDTManager] parseCommentThread: failed to parse, keys: \(dict.keys)")
            } else {
                print("[CRDTManager] parseCommentThread: item is not a dictionary")
            }
            return nil
        }

        let contentJson = dict["contentJson"] as? String
        let resolvedBy = dict["resolvedBy"] as? String
        let resolvedAt: Date? = (dict["resolvedAt"] as? Double).map { Date(timeIntervalSince1970: $0 / 1000) }

        return CommentThread(
            id: id,
            noteId: noteId,
            anchorStartBase64: anchorStartBase64,
            anchorEndBase64: anchorEndBase64,
            originalText: originalText,
            authorId: authorId,
            authorName: authorName,
            authorHandle: authorHandle,
            content: content,
            contentJson: contentJson,
            created: Date(timeIntervalSince1970: created / 1000),
            modified: Date(timeIntervalSince1970: modified / 1000),
            resolved: resolved,
            resolvedBy: resolvedBy,
            resolvedAt: resolvedAt
        )
    }

    /// Parse a JavaScript object into a CommentReply
    func parseCommentReply(_ item: Any) -> CommentReply? {
        guard let dict = item as? [String: Any],
              let id = dict["id"] as? String,
              let threadId = dict["threadId"] as? String,
              let authorId = dict["authorId"] as? String,
              let authorName = dict["authorName"] as? String,
              let authorHandle = dict["authorHandle"] as? String,
              let content = dict["content"] as? String,
              let created = dict["created"] as? Double,
              let modified = dict["modified"] as? Double else {
            return nil
        }

        return CommentReply(
            id: id,
            threadId: threadId,
            authorId: authorId,
            authorName: authorName,
            authorHandle: authorHandle,
            content: content,
            contentJson: dict["contentJson"] as? String,
            created: Date(timeIntervalSince1970: created / 1000),
            modified: Date(timeIntervalSince1970: modified / 1000)
        )
    }

    /// Parse a JavaScript object into a CommentReaction
    func parseCommentReaction(_ item: Any) -> CommentReaction? {
        guard let dict = item as? [String: Any],
              let id = dict["id"] as? String,
              let targetTypeStr = dict["targetType"] as? String,
              let targetType = CommentReactionTargetType(rawValue: targetTypeStr),
              let targetId = dict["targetId"] as? String,
              let emoji = dict["emoji"] as? String,
              let authorId = dict["authorId"] as? String,
              let authorName = dict["authorName"] as? String,
              let created = dict["created"] as? Double else {
            return nil
        }

        return CommentReaction(
            id: id,
            targetType: targetType,
            targetId: targetId,
            emoji: emoji,
            authorId: authorId,
            authorName: authorName,
            created: Date(timeIntervalSince1970: created / 1000)
        )
    }
}
