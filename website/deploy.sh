#!/bin/bash
# NoteCove Website Deployment Script
# Deploys the Astro site to Dreamhost

set -e

# Configuration
DREAMHOST_USER="${DREAMHOST_USER:-andycsillag}"
DREAMHOST_HOST="${DREAMHOST_HOST:-thecsillags.com}"
DREAMHOST_PATH="${DREAMHOST_PATH:-~/notecove.io}"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

echo -e "${GREEN}NoteCove Website Deployment${NC}"
echo "=================================="
echo ""

if [ "$DREAMHOST_USER" = "your_username" ] || [ "$DREAMHOST_HOST" = "your_host.dreamhost.com" ]; then
    echo -e "${RED}Error: Please configure DREAMHOST_USER and DREAMHOST_HOST${NC}"
    exit 1
fi

# Step 1: Build
echo -e "${YELLOW}Step 1: Building Astro site...${NC}"
pnpm build

if [ ! -d "dist" ]; then
    echo -e "${RED}Error: Build directory dist/ not found${NC}"
    exit 1
fi

echo -e "${GREEN}✓ Build complete${NC}"
echo ""

# Step 2: Deploy via rsync
echo -e "${YELLOW}Step 2: Deploying to Dreamhost...${NC}"
echo "Target: $DREAMHOST_USER@$DREAMHOST_HOST:$DREAMHOST_PATH"
echo ""

rsync -avz --delete \
    --exclude='.DS_Store' \
    --exclude='*.log' \
    --exclude='signups.db' \
    --exclude='/updates/' \
    dist/ \
    "$DREAMHOST_USER@$DREAMHOST_HOST:$DREAMHOST_PATH/"

if [ $? -eq 0 ]; then
    echo ""
    echo -e "${GREEN}✓ Deployment complete!${NC}"
    echo ""
    echo "Your site should now be accessible at:"
    echo "  https://notecove.io"
else
    echo -e "${RED}✗ Deployment failed${NC}"
    exit 1
fi
