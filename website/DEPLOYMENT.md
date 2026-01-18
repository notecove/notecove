# Website Deployment Guide

This document describes how to deploy the NoteCove documentation website to Dreamhost.

## Prerequisites

1. Dreamhost hosting account with SSH access
2. SSH key configured for passwordless login (recommended)
3. rsync installed locally (included on macOS/Linux)

## Initial Setup

### 1. Configure SSH Access

If you haven't already, set up SSH key authentication to Dreamhost:

```bash
# Generate SSH key if you don't have one
ssh-keygen -t ed25519 -C "your_email@example.com"

# Copy your public key to Dreamhost
ssh-copy-id your_username@your_host.dreamhost.com
```

### 2. Create .htpasswd File on Dreamhost

For staging environment with password protection:

```bash
# SSH into Dreamhost
ssh your_username@your_host.dreamhost.com

# Create password file (replace 'username' with desired login name)
htpasswd -c ~/.htpasswd username

# Enter password when prompted
# The -c flag creates a new file; omit it to add additional users
```

### 3. Configure Deployment Script

Edit `website/deploy.sh` and update the configuration variables:

```bash
DREAMHOST_USER="your_username"
DREAMHOST_HOST="your_host.dreamhost.com"
DREAMHOST_PATH="~/notecove.io"  # or whatever your web directory is
```

Alternatively, set environment variables:

```bash
export DREAMHOST_USER=your_username
export DREAMHOST_HOST=your_host.dreamhost.com
export DREAMHOST_PATH=~/notecove.io
```

## Deployment Process

### Quick Deployment

From the `website/` directory:

```bash
./deploy.sh
```

This script will:

1. Build the VitePress site
2. Create `.htaccess` for basic authentication (if not already present)
3. Deploy files to Dreamhost via rsync

### Manual Deployment

If you prefer manual deployment:

```bash
# 1. Build the site
pnpm build

# 2. Create .htaccess in .vitepress/dist/
cat > .vitepress/dist/.htaccess << EOF
AuthType Basic
AuthName "NoteCove Staging"
AuthUserFile /home/your_username/.htpasswd
Require valid-user
EOF

# 3. Deploy via rsync
rsync -avz --delete .vitepress/dist/ \
  your_username@your_host.dreamhost.com:~/notecove.io/
```

## Configuration Files

### .htaccess

The deployment script automatically creates `.htaccess` for HTTP basic authentication:

```apache
AuthType Basic
AuthName "NoteCove Staging"
AuthUserFile /home/your_username/.htpasswd
Require valid-user
```

To remove password protection (when ready for public release):

- Delete `.htaccess` from the Dreamhost deployment directory
- Or comment out the auth lines

### .htpasswd

Location: `~/.htpasswd` on Dreamhost server

Format (hashed passwords):

```
username:$apr1$abc123$hashedpassword
```

To add/update users:

```bash
# Add new user (omit -c flag if file already exists)
htpasswd ~/.htpasswd new_username

# Change password for existing user
htpasswd ~/.htpasswd existing_username
```

## Directory Structure

On Dreamhost:

```
~/notecove.io/
├── .htaccess              # HTTP basic auth config
├── index.html             # Home page
├── termsofservice.html    # Terms of Service
├── privacypolicy.html     # Privacy Policy
├── assets/                # CSS, JS, images
├── guide/                 # Guide pages
├── features/              # Feature documentation
├── architecture/          # Architecture docs
└── technical_documents/   # Technical docs
```

## Troubleshooting

### Permission Denied

If you get permission errors during deployment:

```bash
# SSH into Dreamhost and check permissions
ssh your_username@your_host.dreamhost.com
cd ~/notecove.io
ls -la
```

### .htaccess Not Working

If password protection isn't working:

1. Verify `.htaccess` exists in the web root
2. Check that the `AuthUserFile` path is correct (should be absolute path)
3. Ensure `.htpasswd` exists and has correct permissions (644)
4. Check Dreamhost panel to ensure .htaccess override is enabled

### rsync Errors

If rsync fails:

```bash
# Test SSH connection first
ssh your_username@your_host.dreamhost.com

# Use verbose rsync to see what's happening
rsync -avz --progress .vitepress/dist/ \
  your_username@your_host.dreamhost.com:~/notecove.io/
```

## Removing Password Protection

When ready to make the site public:

```bash
# SSH into Dreamhost
ssh your_username@your_host.dreamhost.com

# Remove or rename .htaccess
cd ~/notecove.io
mv .htaccess .htaccess.bak
```

Or edit `.htaccess` and comment out auth lines:

```apache
# AuthType Basic
# AuthName "NoteCove Staging"
# AuthUserFile /home/your_username/.htpasswd
# Require valid-user
```

## Credentials Storage

**Important**: Do NOT commit credentials to git

Recommended storage locations:

- SSH config: `~/.ssh/config`
- Environment variables: `~/.bashrc` or `~/.zshrc`
- Password manager for .htpasswd credentials

Example SSH config (`~/.ssh/config`):

```
Host notecove-dreamhost
    HostName your_host.dreamhost.com
    User your_username
    IdentityFile ~/.ssh/id_ed25519
```

Then use:

```bash
rsync -avz .vitepress/dist/ notecove-dreamhost:~/notecove.io/
```

## Automated Deployment (Optional)

To automate deployment on git push, you could:

1. Use GitHub Actions with Dreamhost SSH
2. Set up a git hook on Dreamhost
3. Use a CI/CD service

Example GitHub Actions workflow would require adding Dreamhost SSH key as a secret.
