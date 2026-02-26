# Phase 4: Smart Folder Sync Tests

**Status:** 🟩 Done

**Files:**

- NEW: `packages/desktop/e2e/smart-folder-sync.spec.ts`
- NEW: `packages/desktop/e2e/ios-desktop-smart-folder-sync.spec.ts`

## Overview

Smart folder cross-instance and iOS↔Desktop sync tests. Fields: name, icon, filter (JSON), sort (JSON), deleted. Uses SmartFolderDoc (singleton CRDT per SD at `{SD}/virtual-folders/`).

No existing smart folder sync tests existed — all tests are new.

## Tests Added

### 4.1 Cross-Instance CRUD — Per Field (`smart-folder-sync.spec.ts`) ✅

- name: create smart folder on A → appears on B
- name: rename on A → B sees new name
- icon: change icon on A → B sees new icon
- filter: update filter on A → B query config changes
- sort: update sort on A → B sort config changes
- deleted: delete on A → disappears from B

### 4.2 Restart Persistence (`smart-folder-sync.spec.ts`) ✅

- create smart folder → restart → still in list
- create + update filter → restart → filter still applied
- delete smart folder → restart → not in list

### 4.3 iOS↔Desktop Sync (`ios-desktop-smart-folder-sync.spec.ts`) ✅

iOS → Desktop:

- iOS creates smart folder → desktop shows it
- iOS renames smart folder → desktop updates
- iOS updates smart folder filter → desktop query config changes
- iOS deletes smart folder → desktop removes it

Desktop → iOS (CRDT inspection):

- desktop creates smart folder → CRDT files at virtual-folders/logs/
- desktop updates smart folder → CRDT contains updated fields (name, icon, filter)
- desktop deletes smart folder → CRDT contains deleted=true

### 4.4 UI Live Updates (`smart-folder-sync.spec.ts`) ✅

- create on A → B sidebar shows new smart folder WITHOUT reload
- rename on A → B sidebar label changes WITHOUT reload
- delete on A → B sidebar removes it WITHOUT reload
