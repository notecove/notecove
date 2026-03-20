# Release Process

## Version Management

The version number is defined in the root `package.json` and synced to all other locations using automated scripts.

### Single Source of Truth

Edit the version **only** in `/package.json`. The sync scripts will propagate it to:

**package.json files:**

- `packages/desktop/package.json`
- `packages/shared/package.json`
- `packages/cli/package.json`
- `website/package.json`
- `tools/package.json`

**Hardcoded references:**

- `packages/cli/src/version.ts`
- `packages/desktop/src/main/telemetry/__tests__/config.test.ts`
- `packages/desktop/src/main/telemetry/__tests__/logger.test.ts`
- `packages/desktop/src/main/telemetry/logger.example.ts`

### Scripts

#### Bump Version

```bash
pnpm version:bump patch   # 0.1.0 → 0.1.1
pnpm version:bump minor   # 0.1.0 → 0.2.0
pnpm version:bump major   # 0.1.0 → 1.0.0
pnpm version:bump 1.2.3   # Set specific version
```

This updates the root `package.json` and automatically syncs to all other files.

#### Sync Version

```bash
pnpm version:sync         # Sync all files to match root
pnpm version:sync --check # Check if versions are in sync (exits 1 if not)
```

Use `--check` in CI to catch version drift.

### Release Workflow

1. Ensure all changes are committed and CI passes
2. Run `pnpm version:bump <patch|minor|major>`
3. Commit the version bump: `git commit -am "chore: bump version to x.y.z"`
4. Tag the release: `git tag vx.y.z`
5. Build release artifacts (see below)
6. Upload to update server
7. Push with tags: `git push && git push --tags`

## Building a Release

### Prerequisites

#### macOS Code Signing

- Apple Developer ID certificate installed in your keychain
- Environment variables (set before building):
  ```bash
  export CSC_IDENTITY_AUTO_DISCOVERY=true  # or set CSC_NAME to your cert name
  ```

#### Notarization (required)

macOS notarization is required for Gatekeeper-approved distribution (without it, users see a
"NoteCove Not Opened" warning). The team ID (`29MP97KQH3`) is configured in `electron-builder.json5`.

Set these environment variables before building (e.g. in your shell profile):

```bash
export APPLE_ID="your@apple.id"
export APPLE_APP_SPECIFIC_PASSWORD="xxxx-xxxx-xxxx-xxxx"
```

Generate an app-specific password at [account.apple.com](https://account.apple.com) → Sign-In and Security → App-Specific Passwords.

The `release.sh` script will fail fast if these are not set.

### Quick Method (script)

```bash
./scripts/release.sh <version>
```

Examples:

```bash
./scripts/release.sh patch    # 0.3.3 → 0.3.4
./scripts/release.sh minor    # 0.3.3 → 0.4.0
./scripts/release.sh 1.0.0    # explicit version
```

### Manual Method

```bash
# 1. Bump version
pnpm version:bump patch
pnpm version:sync

# 2. Build
cd packages/desktop
pnpm build
pnpm build:browser
pnpm build:cli

# 3. Package
pnpm exec electron-builder --mac --publish never
pnpm exec electron-builder --linux --publish never
```

## Release Artifacts

After building, artifacts are in `packages/desktop/release/<version>/`:

| File                               | Platform              | Purpose                            |
| ---------------------------------- | --------------------- | ---------------------------------- |
| `NoteCove-<ver>-arm64-mac.zip`     | macOS (Apple Silicon) | Auto-update artifact               |
| `NoteCove-<ver>-x64-mac.zip`       | macOS (Intel)         | Auto-update artifact               |
| `NoteCove-<ver>-universal-mac.zip` | macOS (Universal)     | Auto-update artifact               |
| `NoteCove-<ver>-arm64.dmg`         | macOS (Apple Silicon) | Manual install                     |
| `NoteCove-<ver>-x64.dmg`           | macOS (Intel)         | Manual install                     |
| `NoteCove-<ver>-universal.dmg`     | macOS (Universal)     | Manual install                     |
| `NoteCove-<ver>.AppImage`          | Linux (x64)           | Auto-update artifact               |
| `NoteCove-<ver>-amd64.deb`         | Linux (Debian/Ubuntu) | Manual install                     |
| `NoteCove-<ver>.x86_64.rpm`        | Linux (Fedora/RHEL)   | Manual install                     |
| `latest-mac.yml`                   | macOS                 | Update manifest (electron-updater) |
| `latest-linux.yml`                 | Linux                 | Update manifest (electron-updater) |

## Uploading to Update Server

### Update Server Structure

The update server at `https://notecove.com/updates/` hosts:

```
updates/
  latest-mac.yml          ← electron-updater checks this
  latest-linux.yml        ← electron-updater checks this
  NoteCove-0.4.0-arm64-mac.zip
  NoteCove-0.4.0-x64-mac.zip
  NoteCove-0.4.0-universal-mac.zip
  NoteCove-0.4.0.AppImage
```

### Upload Script

```bash
./scripts/upload-release.sh <version> <destination>
```

Examples:

```bash
# SSH/rsync
./scripts/upload-release.sh 0.4.0 user@server:/var/www/notecove.com/updates/

# Local directory (for testing with a local HTTP server)
./scripts/upload-release.sh 0.4.0 /tmp/test-update-server/

# S3
./scripts/upload-release.sh 0.4.0 s3://notecove-releases/updates/
```

### YAML Manifest Format

electron-builder generates `latest-mac.yml` and `latest-linux.yml` automatically. Example:

```yaml
version: 0.4.0
files:
  - url: NoteCove-0.4.0-arm64-mac.zip
    sha512: <hash>
    size: 123456789
path: NoteCove-0.4.0-arm64-mac.zip
sha512: <hash>
releaseDate: '2026-03-02T12:00:00.000Z'
```

## Testing Auto-Update Locally

1. Build a release with the current version
2. Upload to a local HTTP server:
   ```bash
   ./scripts/upload-release.sh 0.3.3 /tmp/test-update-server/
   cd /tmp/test-update-server && python3 -m http.server 8080
   ```
3. Edit `packages/desktop/dev-app-update.yml` to point to `http://localhost:8080`
4. Build a release with a _lower_ version (e.g., 0.3.2)
5. Run the lower version — it should detect the update and prompt to install

## Linux-Specific Notes

- **AppImage**: Auto-update works. The app downloads and replaces the AppImage in-place.
- **DEB/RPM**: Auto-update is NOT supported. Users see a "Download" button that links to the website. They need to manually download and install the new .deb or .rpm.
- The `APPIMAGE` environment variable is automatically set when running from an AppImage. The service uses this to detect the packaging format.

## Release Checklist

Before releasing:

- [ ] All CI checks pass (format, lint, typecheck, test)
- [ ] iOS build succeeds
- [ ] Version bump committed
- [ ] Release artifacts built and tested locally
- [ ] Artifacts uploaded to update server
- [ ] Verify update manifest is accessible: `curl https://notecove.com/updates/latest-mac.yml`
- [ ] Test auto-update from a previous version
