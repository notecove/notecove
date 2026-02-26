# Phase 4: Smart Folder Sync Tests

**Status:** 🟥 To Do

**Files:**
- NEW: `packages/desktop/e2e/smart-folder-sync.spec.ts`
- NEW: `packages/desktop/e2e/ios-desktop-smart-folder-sync.spec.ts`

## Overview

Smart folder cross-instance and iOS↔Desktop sync tests. Fields: name, icon, filter (JSON), sort (JSON), deleted. Uses SmartFolderDoc (singleton CRDT per SD at `{SD}/virtual-folders/`).

No existing smart folder sync tests exist — all tests are new.

## Test Groups

### 4.1 Cross-Instance CRUD — Per Field (`smart-folder-sync.spec.ts`)

```
describe('smart folder cross-instance sync')
  - name: create smart folder on A → appears on B sidebar
  - name: rename on A → B sidebar label updates
  - icon: change icon on A → B sidebar icon updates
  - filter: update filter config on A → B query results change
  - sort: update sort config on A → B result ordering changes
  - deleted: delete on A → disappears from B sidebar
```

### 4.2 Restart Persistence (`smart-folder-sync.spec.ts`)

```
describe('smart folder restart persistence')
  - create smart folder → restart → still in sidebar
  - create, update filter → restart → filter still applied (query returns correct results)
  - delete smart folder → restart → not in sidebar
```

### 4.3 iOS↔Desktop Sync (`ios-desktop-smart-folder-sync.spec.ts`)

Requires Phase 1 iOS simulator additions.

```
describe('iOS to desktop smart folder sync')
  - iOS creates smart folder → desktop sidebar shows it
  - iOS updates smart folder name → desktop sidebar updates
  - iOS updates smart folder filter → desktop query results change
  - iOS deletes smart folder → desktop sidebar removes it

describe('desktop to iOS smart folder sync - CRDT inspection')
  - desktop creates smart folder → CRDT files at virtual-folders/logs/
  - desktop updates smart folder → CRDT contains updated fields
  - desktop deletes smart folder → CRDT contains deleted=true
```

### 4.4 UI Live Updates (`smart-folder-sync.spec.ts`)

```
describe('smart folder UI live updates')
  - create on A → B sidebar shows new smart folder WITHOUT reload
  - rename on A → B sidebar label changes WITHOUT reload
  - delete on A → B sidebar removes it WITHOUT reload
  - update filter on A → B query results change when viewing smart folder
```
