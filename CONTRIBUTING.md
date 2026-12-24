# Contributing to NoteCove

Thanks for your interest in contributing! This document covers what you need to know before opening an issue or a pull request.

## Project Scope

This repository contains the open-source parts of NoteCove, licensed under Apache-2.0:

- `packages/cli` — command-line interface
- `packages/shared` — shared TypeScript CRDT/sync logic
- `packages/desktop` — Electron desktop app
- `packages/ios` — native Swift iOS app
- `packages/mac-tabs` — native macOS tabs support
- `packages/mpc-native` — native multi-party computation module
- `packages/macos` — macOS-specific native code

`packages/admin-cli` is a maintainer-only administrative tool and is **not** part of this open-source repository.

## Before You Start

**Please open an issue before writing a pull request**, especially for anything beyond a trivial fix. Describe the problem or feature and your proposed approach, and wait for a maintainer to weigh in before investing time in an implementation. This avoids duplicate work and wasted effort on approaches that won't be accepted.

Issues that have been reviewed and accepted by a maintainer are marked with a `triaged` label. If you want to see what's confirmed and ready to work on versus unreviewed reports, filter by that label.

## Getting Started

### Prerequisites

- Node.js >= 18
- pnpm >= 8
- For iOS: Xcode and the iOS SDK

### Setup

```bash
# Install dependencies
pnpm install

# Build all packages
pnpm build

# Run tests
pnpm test

# Run local CI (before committing)
pnpm ci-local
```

### Using Claude Code

If you use [Claude Code](https://claude.com/claude-code), this repo ships a `/feature-nc` slash command that drives a structured implementation workflow (analysis and questions, then a plan, then a plan critique, then implementation) against a Notecove instance for tracking. It's optional, but it's how the maintainers work and it's worth trying if you're doing more than a trivial fix.

- Run `/feature-nc-installation` once per clone to configure it (it writes a gitignored `.claude/feature-nc.local.json` with your own Notecove project/folder IDs — nothing personal ever gets committed).
- After that, invoke it with `/feature-nc <issue URL or description>` to start a session.
- The installer also offers to symlink the skill into `~/.claude/skills/` so `/feature-nc` is available outside this repo too.

## Development Workflow

1. Work on a feature branch, not `main`.
2. Make your changes, following the code standards and testing requirements below.
3. Run `pnpm ci-local` and make sure it passes before opening a pull request.
4. Open a pull request against `main`, referencing the issue it addresses (see below).

## Code Standards

Before submitting a pull request, make sure the following all pass:

- `pnpm format:check` — Prettier formatting
- `pnpm lint` — ESLint
- `pnpm typecheck` — TypeScript type checking
- `pnpm knip` — unused files/exports/dependencies check
- `pnpm test` — unit test suite

All of these (plus a few more project-specific checks) are bundled into `pnpm ci-local`, which you should run before opening a PR.

## Testing Requirements

**New features and bug fixes must include tests, written before the fix/feature is implemented:**

1. **Fixing a bug**: write a test that reproduces the bug and fails first, then fix the bug, then confirm the test passes.
2. **New features**: write tests describing the expected behavior first, then implement the feature against them.

This project takes TDD seriously, and this isn't just process for its own sake: **it's easy to write a test after the fact that merely confirms whatever the code already happens to do, without actually proving the code is correct.** A test written first, which genuinely fails before your fix exists, is much stronger evidence that it's testing the right thing. Pull requests that add functionality or fix bugs without a test demonstrating the before/after behavior will be asked to add one before merge.

## Pull Request Process

- PRs are **squash-merged** — your branch's individual commits won't appear in `main`'s history, only the final squashed commit, so don't worry about making every intermediate commit perfect.
- **Reference the GitHub issue your PR addresses** (e.g. `Closes #123`) in the PR description.
- See the [pull request template](.github/pull_request_template.md) for what we expect in a PR description.
- A maintainer will review your PR; please be responsive to review feedback. PRs are merged only after CI passes and review is complete.

## Developer Certificate of Origin (DCO)

All contributions must be signed off under the [Developer Certificate of Origin](https://developercertificate.org/), certifying that you wrote the contribution or otherwise have the right to submit it under this project's license.

Sign off your commits with the `-s` flag:

```bash
git commit -s -m "your commit message"
```

This adds a `Signed-off-by` trailer to your commit message using your configured git name and email. Pull requests with unsigned commits will need to be amended before merge.

## Code of Conduct

This project follows a [Code of Conduct](./CODE_OF_CONDUCT.md). By participating, you are expected to uphold it.

## Reporting Security Issues

Please **do not** open a public GitHub issue for security vulnerabilities. See [SECURITY.md](./SECURITY.md) for how to report them privately.

## Questions?

If anything here is unclear, open an issue and ask — improvements to this document are welcome too.
