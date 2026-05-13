#!/bin/bash
set -e

# iOS Local CI Script
# Runs all checks for the iOS app (SwiftLint + Tests + Coverage)
#
# Usage:
#   ./ci-local.sh        # Full CI with coverage gates
#   ./ci-local.sh --fast # Skip coverage gates (for rapid iteration)

# Configuration
MIN_COVERAGE=8  # Minimum code coverage percentage (baseline: 10%, starting at 8% with room for variance)
SIMULATOR="platform=iOS Simulator,name=iPhone 17,OS=26.2"
PROJECT="NoteCove.xcodeproj"
SCHEME="NoteCove"
FAST_MODE=false

# Parse arguments
if [[ "$*" == *"--fast"* ]]; then
  FAST_MODE=true
fi

# Color output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

echo -e "${BLUE}========================================${NC}"
if [ "$FAST_MODE" = true ]; then
  echo -e "${BLUE}⚡ iOS Local CI (FAST MODE - no coverage gates)${NC}"
else
  echo -e "${BLUE}🚀 iOS Local CI (FULL MODE - with coverage gates)${NC}"
fi
echo -e "${BLUE}========================================${NC}\n"

# Step 0: Rebuild iOS Bridge Bundle
echo -e "${BLUE}📋 Step 0: Rebuilding iOS bridge bundle...${NC}"
cd ../shared
if pnpm build:ios; then
  echo -e "${GREEN}✅ iOS bridge bundle rebuilt and copied${NC}\n"
else
  echo -e "${RED}❌ Failed to rebuild iOS bridge bundle${NC}\n"
  exit 1
fi
cd ../ios

# Step 1: SwiftLint
echo -e "${BLUE}📋 Step 1/3: Running SwiftLint...${NC}"
if which swiftlint >/dev/null; then
  swiftlint
  if [ $? -eq 0 ]; then
    echo -e "${GREEN}✅ SwiftLint passed${NC}\n"
  else
    echo -e "${RED}❌ SwiftLint failed${NC}\n"
    exit 1
  fi
else
  echo -e "${YELLOW}⚠️  SwiftLint not installed, skipping...${NC}\n"
fi

# Step 2: Run Tests with Coverage
echo -e "${BLUE}📋 Step 2/4: Running integration tests...${NC}"

# Clean up old test results
rm -rf ./test-results.xcresult ./coverage.json

xcodebuild test \
  -project "$PROJECT" \
  -scheme "$SCHEME" \
  -destination "$SIMULATOR" \
  -only-testing:NoteCoveTests \
  -enableCodeCoverage YES \
  -resultBundlePath ./test-results.xcresult \
  | xcbeautify || (echo -e "${RED}❌ Integration tests failed${NC}\n" && exit 1)

echo -e "${GREEN}✅ Integration tests passed${NC}\n"

# Step 3: Run UI Tests
echo -e "${BLUE}📋 Step 3/4: Running UI tests...${NC}"

xcodebuild test \
  -project "$PROJECT" \
  -scheme "$SCHEME" \
  -destination "$SIMULATOR" \
  -only-testing:NoteCoveUITests \
  | xcbeautify || (echo -e "${RED}❌ UI tests failed${NC}\n" && exit 1)

echo -e "${GREEN}✅ UI tests passed${NC}\n"

# Step 4: Check Coverage (unless in fast mode)
if [ "$FAST_MODE" = false ]; then
  echo -e "${BLUE}📋 Step 4/4: Checking code coverage...${NC}"

  # Extract coverage using xcrun
  if ! xcrun xccov view --report --json ./test-results.xcresult > coverage.json 2>/dev/null; then
    echo -e "${YELLOW}⚠️  Warning: Could not extract coverage data${NC}"
    echo -e "${YELLOW}   Make sure code coverage is enabled in scheme settings${NC}\n"
    rm -rf coverage.json test-results.xcresult
    exit 1
  fi

  # Parse coverage percentage for NoteCove target
  COVERAGE=$(python3 -c "
import json
import sys

try:
    with open('coverage.json') as f:
        data = json.load(f)

    # Find NoteCove target coverage
    for target in data.get('targets', []):
        if target['name'] == 'NoteCove.app':
            coverage = target['lineCoverage'] * 100
            print(f'{coverage:.1f}')
            sys.exit(0)

    print('0.0')
except Exception as e:
    print('0.0', file=sys.stderr)
    sys.exit(1)
")

  echo -e "   Current coverage: ${COVERAGE}%"
  echo -e "   Minimum required: ${MIN_COVERAGE}%"

  # Compare coverage
  MEETS_THRESHOLD=$(python3 -c "print('yes' if float('$COVERAGE') >= float('$MIN_COVERAGE') else 'no')")

  if [ "$MEETS_THRESHOLD" = "yes" ]; then
    echo -e "${GREEN}✅ Coverage check passed${NC}\n"
  else
    echo -e "${RED}❌ Coverage check failed: ${COVERAGE}% < ${MIN_COVERAGE}%${NC}\n"
    exit 1
  fi
else
  echo -e "${YELLOW}⚡ Skipping coverage check (fast mode)${NC}\n"
fi

# Cleanup
rm -rf coverage.json test-results.xcresult

echo -e "${GREEN}========================================${NC}"
echo -e "${GREEN}✅ All iOS CI checks passed!${NC}"
echo -e "${GREEN}========================================${NC}\n"
