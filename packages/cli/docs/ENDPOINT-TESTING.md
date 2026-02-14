# CLI Endpoint Testing with curl

This document provides curl examples for manually testing CLI server endpoints during development.

## Getting Your Auth Token

First, extract your shared secret from the `.notecove` config file:

```bash
# From your project directory
cat .notecove | jq -r '.sharedSecret'
```

Or use the debug command:

```bash
notecove debug
# Look for the config file path, then:
cat /path/to/.notecove
```

Set it as an environment variable for convenience:

```bash
export NOTECOVE_TOKEN="your-shared-secret-here"
export NOTECOVE_SOCKET="/path/to/socket"  # From notecove debug
```

## Health Check

```bash
curl --unix-socket "$NOTECOVE_SOCKET" \
  http://localhost/cli/health
```

Expected response:

```json
{ "status": "ok" }
```

## Note Endpoints (Phase 9.1)

### List Notes

```bash
curl --unix-socket "$NOTECOVE_SOCKET" \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  http://localhost/cli/notes
```

With filters:

```bash
curl --unix-socket "$NOTECOVE_SOCKET" \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  "http://localhost/cli/notes?folderId=abc123&limit=10"
```

### Get Note by ID

```bash
curl --unix-socket "$NOTECOVE_SOCKET" \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  http://localhost/cli/notes/NOTE_ID_HERE
```

### Create Note

```bash
curl --unix-socket "$NOTECOVE_SOCKET" \
  -X POST \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Test Note",
    "folderId": "folder-id-or-null",
    "content": "# Hello\n\nThis is test content",
    "contentFormat": "markdown"
  }' \
  http://localhost/cli/notes
```

### Update Note

```bash
curl --unix-socket "$NOTECOVE_SOCKET" \
  -X PATCH \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Updated Title",
    "content": "Updated content"
  }' \
  http://localhost/cli/notes/NOTE_ID_HERE
```

### Append to Note

```bash
curl --unix-socket "$NOTECOVE_SOCKET" \
  -X PATCH \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "appendContent": "\n\nAppended paragraph"
  }' \
  http://localhost/cli/notes/NOTE_ID_HERE
```

### Delete Note

```bash
curl --unix-socket "$NOTECOVE_SOCKET" \
  -X DELETE \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  http://localhost/cli/notes/NOTE_ID_HERE
```

## Folder Endpoints (Phase 9.3)

### List Folders

```bash
curl --unix-socket "$NOTECOVE_SOCKET" \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  http://localhost/cli/folders
```

### Get Folder by ID

```bash
curl --unix-socket "$NOTECOVE_SOCKET" \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  http://localhost/cli/folders/FOLDER_ID_HERE
```

### Create Folder

```bash
curl --unix-socket "$NOTECOVE_SOCKET" \
  -X POST \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "New Folder",
    "parentId": "parent-id-or-null"
  }' \
  http://localhost/cli/folders
```

### Rename Folder

```bash
curl --unix-socket "$NOTECOVE_SOCKET" \
  -X PATCH \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Renamed Folder"
  }' \
  http://localhost/cli/folders/FOLDER_ID_HERE
```

### Delete Folder

```bash
# Empty folder
curl --unix-socket "$NOTECOVE_SOCKET" \
  -X DELETE \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  http://localhost/cli/folders/FOLDER_ID_HERE

# Recursive delete
curl --unix-socket "$NOTECOVE_SOCKET" \
  -X DELETE \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  "http://localhost/cli/folders/FOLDER_ID_HERE?recursive=true"
```

## Search Endpoints (Phase 9.2)

### Unified Search

```bash
# Search all
curl --unix-socket "$NOTECOVE_SOCKET" \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  "http://localhost/cli/search?q=authentication"

# Search notes only
curl --unix-socket "$NOTECOVE_SOCKET" \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  "http://localhost/cli/search?q=authentication&type=notes"

# Search tasks only
curl --unix-socket "$NOTECOVE_SOCKET" \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  "http://localhost/cli/search?q=authentication&type=tasks"

# With folder filter
curl --unix-socket "$NOTECOVE_SOCKET" \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  "http://localhost/cli/search?q=auth&type=notes&folder=FOLDER_ID&limit=20"
```

### Open in Desktop App

```bash
# Open note
curl --unix-socket "$NOTECOVE_SOCKET" \
  -X POST \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "type": "note",
    "id": "NOTE_ID_HERE"
  }' \
  http://localhost/cli/open

# Open note with section targeting
curl --unix-socket "$NOTECOVE_SOCKET" \
  -X POST \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "type": "note",
    "id": "NOTE_ID_HERE",
    "section": "Section Name"
  }' \
  http://localhost/cli/open

# Open task
curl --unix-socket "$NOTECOVE_SOCKET" \
  -X POST \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "type": "task",
    "id": "TASK_ID_HERE"
  }' \
  http://localhost/cli/open
```

## Metadata Endpoints (Phase 9.5)

### Tags

```bash
# List all tags
curl --unix-socket "$NOTECOVE_SOCKET" \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  http://localhost/cli/tags

# Get note tags
curl --unix-socket "$NOTECOVE_SOCKET" \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  http://localhost/cli/notes/NOTE_ID/tags

# Add tag to note
curl --unix-socket "$NOTECOVE_SOCKET" \
  -X POST \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"tag": "important"}' \
  http://localhost/cli/notes/NOTE_ID/tags

# Remove tag from note
curl --unix-socket "$NOTECOVE_SOCKET" \
  -X DELETE \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  http://localhost/cli/notes/NOTE_ID/tags/important
```

### Labels

```bash
# List all labels
curl --unix-socket "$NOTECOVE_SOCKET" \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  http://localhost/cli/labels

# Create label
curl --unix-socket "$NOTECOVE_SOCKET" \
  -X POST \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Priority",
    "color": "red"
  }' \
  http://localhost/cli/labels

# Get note labels
curl --unix-socket "$NOTECOVE_SOCKET" \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  http://localhost/cli/notes/NOTE_ID/labels

# Add label to note
curl --unix-socket "$NOTECOVE_SOCKET" \
  -X POST \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"labelId": "LABEL_ID"}' \
  http://localhost/cli/notes/NOTE_ID/labels

# Remove label from note
curl --unix-socket "$NOTECOVE_SOCKET" \
  -X DELETE \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  http://localhost/cli/notes/NOTE_ID/labels/LABEL_ID
```

### Custom Fields

```bash
# Get note fields
curl --unix-socket "$NOTECOVE_SOCKET" \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  http://localhost/cli/notes/NOTE_ID/fields

# Set custom field
curl --unix-socket "$NOTECOVE_SOCKET" \
  -X POST \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "key": "priority",
    "value": "high",
    "type": "text"
  }' \
  http://localhost/cli/notes/NOTE_ID/fields

# Delete custom field
curl --unix-socket "$NOTECOVE_SOCKET" \
  -X DELETE \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  http://localhost/cli/notes/NOTE_ID/fields/priority
```

## Tips

### Pretty Print JSON

Add ` | jq` to the end of any command:

```bash
curl --unix-socket "$NOTECOVE_SOCKET" \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  http://localhost/cli/notes | jq
```

### Save Response to File

```bash
curl --unix-socket "$NOTECOVE_SOCKET" \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  http://localhost/cli/notes \
  -o notes.json
```

### Timing Requests

```bash
time curl --unix-socket "$NOTECOVE_SOCKET" \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  http://localhost/cli/notes
```

### Testing Error Cases

```bash
# Invalid auth token
curl --unix-socket "$NOTECOVE_SOCKET" \
  -H "Authorization: Bearer invalid-token" \
  http://localhost/cli/notes

# Missing note ID (404)
curl --unix-socket "$NOTECOVE_SOCKET" \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  http://localhost/cli/notes/nonexistent

# Invalid request body (400)
curl --unix-socket "$NOTECOVE_SOCKET" \
  -X POST \
  -H "Authorization: Bearer $NOTECOVE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"invalid": "data"}' \
  http://localhost/cli/notes
```

## Troubleshooting

### Cannot connect to socket

Make sure Notecove is running and check the socket path:

```bash
notecove debug
```

### 401 Unauthorized

Check your auth token is correct:

```bash
cat .notecove | jq -r '.sharedSecret'
```

### Socket permission denied

On some systems, you may need to adjust socket permissions or run with appropriate permissions.
