#!/bin/bash
#
# cleanup-branches.sh - Delete local branches that have been merged into main
#
# Usage:
#   ./scripts/cleanup-branches.sh           # Delete merged branches
#   ./scripts/cleanup-branches.sh --dry-run # Show what would be deleted
#   ./scripts/cleanup-branches.sh --help    # Show this help
#
# Protected branches (never deleted):
#   - main
#   - Currently checked out branch
#   - Branches used by git worktrees
#   - "Safe branches" matching worktree directory names (e.g., notecove, notecove-2)
#
# After cleanup, lists unmerged branches for manual review.

set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

DRY_RUN=false

# Parse arguments
for arg in "$@"; do
    case $arg in
        --dry-run)
            DRY_RUN=true
            ;;
        --help|-h)
            head -n 17 "$0" | tail -n 15 | sed 's/^# *//'
            exit 0
            ;;
        *)
            echo "Unknown argument: $arg"
            echo "Use --help for usage information"
            exit 1
            ;;
    esac
done

# Get protected branches
CURRENT_BRANCH=$(git branch --show-current)
PROTECTED_BRANCHES=("main" "$CURRENT_BRANCH")

# Add worktree branches and "safe branches" (directory names) to protected list
while IFS= read -r line; do
    # Worktree output format: /path/to/worktree  commit [branch]
    # Protect the current branch of each worktree
    if [[ $line =~ \[([^\]]+)\] ]]; then
        PROTECTED_BRANCHES+=("${BASH_REMATCH[1]}")
    fi
    # Protect "safe branches" matching the worktree directory name
    worktree_path=$(echo "$line" | awk '{print $1}')
    safe_branch=$(basename "$worktree_path")
    PROTECTED_BRANCHES+=("$safe_branch")
done < <(git worktree list)

# Remove duplicates from protected list
PROTECTED_BRANCHES=($(printf '%s\n' "${PROTECTED_BRANCHES[@]}" | sort -u))

echo -e "${BLUE}Protected branches:${NC}"
for branch in "${PROTECTED_BRANCHES[@]}"; do
    echo "  - $branch"
done
echo ""

# Function to check if branch is protected
is_protected() {
    local branch="$1"
    for protected in "${PROTECTED_BRANCHES[@]}"; do
        if [[ "$branch" == "$protected" ]]; then
            return 0
        fi
    done
    return 1
}

# Get merged branches (strip leading *, +, or spaces from git branch output)
MERGED_BRANCHES=$(git branch --merged main | sed 's/^[*+ ] *//' | grep -v '^main$' || true)

# Count branches to delete
DELETE_COUNT=0
DELETED_BRANCHES=()

if [[ -z "$MERGED_BRANCHES" ]]; then
    echo -e "${GREEN}No merged branches to clean up.${NC}"
else
    if $DRY_RUN; then
        echo -e "${YELLOW}DRY RUN - Would delete the following merged branches:${NC}"
    else
        echo -e "${GREEN}Deleting merged branches:${NC}"
    fi

    while IFS= read -r branch; do
        # Skip empty lines
        [[ -z "$branch" ]] && continue

        # Trim whitespace
        branch=$(echo "$branch" | xargs)

        if is_protected "$branch"; then
            echo -e "  ${YELLOW}SKIP${NC} $branch (protected)"
        else
            if $DRY_RUN; then
                echo -e "  ${RED}DELETE${NC} $branch"
            else
                if git branch -d "$branch" 2>/dev/null; then
                    echo -e "  ${RED}DELETED${NC} $branch"
                    DELETED_BRANCHES+=("$branch")
                else
                    echo -e "  ${YELLOW}FAILED${NC} $branch (may not be fully merged)"
                fi
            fi
            ((DELETE_COUNT++))
        fi
    done <<< "$MERGED_BRANCHES"
fi

echo ""

# Show summary
if $DRY_RUN; then
    echo -e "${BLUE}Summary:${NC} Would delete $DELETE_COUNT branches"
else
    echo -e "${BLUE}Summary:${NC} Deleted ${#DELETED_BRANCHES[@]} branches"
fi

# List unmerged branches for review
UNMERGED_BRANCHES=$(git branch --no-merged main | sed 's/^[*+ ] *//' || true)

if [[ -n "$UNMERGED_BRANCHES" ]]; then
    echo ""
    echo -e "${YELLOW}Unmerged branches (for manual review):${NC}"
    while IFS= read -r branch; do
        [[ -z "$branch" ]] && continue
        branch=$(echo "$branch" | xargs)
        if is_protected "$branch"; then
            echo -e "  $branch ${BLUE}(protected)${NC}"
        else
            # Show last commit date for context
            last_commit=$(git log -1 --format="%cr" "$branch" 2>/dev/null || echo "unknown")
            echo "  $branch (last commit: $last_commit)"
        fi
    done <<< "$UNMERGED_BRANCHES"
fi

echo ""
echo "Done."
