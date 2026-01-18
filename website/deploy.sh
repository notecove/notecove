#!/bin/bash
# NoteCove Website Deployment Script
# Deploys the VitePress site to Dreamhost with basic HTTP authentication

set -e  # Exit on error

# Configuration (edit these values)
DREAMHOST_USER="${DREAMHOST_USER:-andycsillag}"
DREAMHOST_HOST="${DREAMHOST_HOST:-thecsillags.com}"
DREAMHOST_PATH="${DREAMHOST_PATH:-~/notecove.io}"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

echo -e "${GREEN}NoteCove Website Deployment${NC}"
echo "=================================="
echo ""

# Check if we have the required environment variables or defaults
if [ "$DREAMHOST_USER" = "your_username" ] || [ "$DREAMHOST_HOST" = "your_host.dreamhost.com" ]; then
    echo -e "${RED}Error: Please configure DREAMHOST_USER and DREAMHOST_HOST${NC}"
    echo "You can either:"
    echo "  1. Edit the variables in this script"
    echo "  2. Set environment variables:"
    echo "     export DREAMHOST_USER=your_username"
    echo "     export DREAMHOST_HOST=your_host.dreamhost.com"
    echo "     export DREAMHOST_PATH=~/notecove.io  # optional"
    exit 1
fi

# Step 1: Build the site
echo -e "${YELLOW}Step 1: Building VitePress site...${NC}"
pnpm build

if [ ! -d ".vitepress/dist" ]; then
    echo -e "${RED}Error: Build directory .vitepress/dist not found${NC}"
    exit 1
fi

echo -e "${GREEN}✓ Build complete${NC}"
echo ""

# Step 2: Create .htaccess and .htpasswd for basic auth (if not already present)
if [ ! -f ".vitepress/dist/.htaccess" ]; then
    echo -e "${YELLOW}Step 2: Creating .htaccess for basic authentication...${NC}"
    cat > .vitepress/dist/.htaccess << 'EOF'
AuthType Basic
AuthName "NoteCove Staging"
AuthUserFile /home/DREAMHOST_USER/.htpasswd
Require valid-user
EOF

    # Replace DREAMHOST_USER placeholder
    sed -i.bak "s/DREAMHOST_USER/$DREAMHOST_USER/g" .vitepress/dist/.htaccess
    rm .vitepress/dist/.htaccess.bak

    echo -e "${GREEN}✓ .htaccess created${NC}"
    echo -e "${YELLOW}Note: You need to create .htpasswd on Dreamhost if not already done${NC}"
    echo "  SSH into Dreamhost and run:"
    echo "  htpasswd -c ~/.htpasswd username"
else
    echo -e "${YELLOW}Step 2: .htaccess already exists, skipping...${NC}"
fi

echo ""

# Step 3: Deploy to Dreamhost via rsync
echo -e "${YELLOW}Step 3: Deploying to Dreamhost...${NC}"
echo "Target: $DREAMHOST_USER@$DREAMHOST_HOST:$DREAMHOST_PATH"
echo ""

# Use rsync to sync files
rsync -avz --delete \
    --exclude='.DS_Store' \
    --exclude='*.log' \
    .vitepress/dist/ \
    "$DREAMHOST_USER@$DREAMHOST_HOST:$DREAMHOST_PATH/"

if [ $? -eq 0 ]; then
    echo ""
    echo -e "${GREEN}✓ Deployment complete!${NC}"
    echo ""
    echo "Your site should now be accessible at:"
    echo "  https://notecove.io"
    echo ""
    echo "To remove password protection later, delete .htaccess from the deployment directory"
else
    echo -e "${RED}✗ Deployment failed${NC}"
    exit 1
fi
