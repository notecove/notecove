#!/usr/bin/env bash
# lint-crdt-write-invariant.sh
#
# Detects potential violations of the CRDT-before-SQL write invariant.
# See ADR/storage/object-creation-lifecycle.md for the full specification.
#
# This is a heuristic grep-based check. It flags files that contain SQL write
# calls (upsertNote, insertPreparedTask, etc.) so a human can verify the
# CRDT -> activity log -> SQL ordering is correct.
#
# Run: ./scripts/lint-crdt-write-invariant.sh
# Exit code: 0 if no suspicious patterns found, 1 if any found.

set -euo pipefail

RED='\033[0;31m'
YELLOW='\033[0;33m'
GREEN='\033[0;32m'
NC='\033[0m'

VIOLATIONS=0

echo "=== CRDT Write Invariant Lint ==="
echo ""

# Pattern 1: SQL writes in CLI server that might be missing CRDT
echo "--- Checking CLI server for SQL-only write patterns ---"

# Look for repository direct-write methods in CLI server routes
CLI_SERVER="packages/cli/src"
if [ -d "$CLI_SERVER" ]; then
  # Find SQL write calls that are potential violations
  SQL_WRITE_PATTERNS="(deleteTask|deleteNote|archiveProject|restoreProject|createProject|updateProject)\("
  matches=$(grep -rn --include="*.ts" -E "$SQL_WRITE_PATTERNS" "$CLI_SERVER" 2>/dev/null || true)
  if [ -n "$matches" ]; then
    echo -e "${YELLOW}[WARN] CLI server SQL write calls found — verify CRDT is written first:${NC}"
    echo "$matches" | head -30
    echo ""
    VIOLATIONS=$((VIOLATIONS + 1))
  fi
fi

# Pattern 2: Desktop handlers that call upsertNote/insertPreparedTask
# without a nearby activityLogger call (heuristic)
echo "--- Checking desktop handlers for creation without activity log ---"

DESKTOP_HANDLERS="packages/desktop/src/main/ipc/handlers"
if [ -d "$DESKTOP_HANDLERS" ]; then
  for handler in "$DESKTOP_HANDLERS"/*.ts; do
    basename=$(basename "$handler")

    # Find functions that call initializeNote (creation) and check if
    # activityLogger.recordActivity appears in the same function
    if grep -q "initializeNote\|initializeTask" "$handler" 2>/dev/null; then
      if ! grep -q "activityLogger\|recordActivity" "$handler" 2>/dev/null; then
        echo -e "${RED}[ERROR] $basename: has initializeNote/Task but no activityLogger call${NC}"
        VIOLATIONS=$((VIOLATIONS + 1))
      fi
    fi
  done
fi

# Pattern 3: Check for direct database writes bypassing CRDT in handlers
echo ""
echo "--- Checking for direct SQL writes that bypass CRDT ---"

DIRECT_SQL_PATTERNS="database\.(upsertNote|upsertTask|deleteNote|deleteTask)\("
for dir in "$DESKTOP_HANDLERS" "$CLI_SERVER"; do
  if [ -d "$dir" ]; then
    # This is informational — these calls are expected but should always
    # be preceded by CRDT writes in the same code path
    count=$(grep -rn --include="*.ts" -E "$DIRECT_SQL_PATTERNS" "$dir" 2>/dev/null | wc -l | tr -d ' ')
    if [ "$count" -gt 0 ]; then
      echo -e "${YELLOW}[INFO] $dir: $count direct SQL write calls — verify CRDT precedes each${NC}"
    fi
  fi
done

echo ""
if [ "$VIOLATIONS" -gt 0 ]; then
  echo -e "${RED}Found $VIOLATIONS potential violation(s). Review above for details.${NC}"
  echo "See ADR/storage/object-creation-lifecycle.md for the required write sequence."
  exit 1
else
  echo -e "${GREEN}No violations detected.${NC}"
  exit 0
fi
