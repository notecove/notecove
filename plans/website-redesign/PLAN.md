# Website Redesign Plan

**Overall Progress:** `96%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md) | [QUESTIONS-PLAN-1.md](./QUESTIONS-PLAN-1.md)
**Verification:** [VERIFICATION.md](./VERIFICATION.md)
**Video Storyboard:** [VIDEO-STORYBOARD.md](./VIDEO-STORYBOARD.md)

## Key Decisions

- **Tagline**: "NoteCove: A safe harbor for what matters"
- **Framework**: Astro (replacing VitePress entirely)
- **CSS**: Tailwind CSS
- **Domain**: notecove.io
- **Docs**: Keep guide + features, drop architecture
- **Blog**: Yes, with "Why I Built NoteCove" as first post
- **Signup**: PHP (email notification + SQLite backup), local preview mode
- **Color palette**: Nautical-inspired (deep navy, ocean teal, warm sand, white)
- **Screenshots**: Playwright-based capture (existing e2e infrastructure)
- **Logo**: New logo/favicon as part of this work, including 1024x1024 for iOS/Mac app

## Use Cases (for landing page)

1. **Your Personal Knowledge Base** - One SD for your own notes, tasks, and projects
2. **Share with Your Partner** - Shared SD for grocery lists, travel plans, household tasks
3. **Sync Across Work & Personal** - Google Drive for work↔personal, iCloud for Apple ecosystem
4. **For Writers & Creatives** - Scratch pads, character studies, research, manuscript management
5. **Pair with AI Agents** - CLI lets AI assistants create/manage notes and tasks alongside you

## Tasks

### Phase 1: Project Setup

- [x] 🟩 **1.1: Initialize Astro project**
  - [x] 🟩 Back up existing VitePress content (it's on `main`, but note the replacement explicitly)
  - [x] 🟩 Create new Astro project in `website/` (replacing existing VitePress)
  - [x] 🟩 Install dependencies: Astro, Tailwind CSS, @astrojs/sitemap, @tailwindcss/typography
  - [x] 🟩 Configure Astro for static output (for Dreamhost deployment)
  - [x] 🟩 Set up Tailwind with nautical color palette
  - [x] 🟩 Create base layout component (header, footer, responsive nav)
  - [x] 🟩 Verify `pnpm --filter @notecove/website dev` and `build` work
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **1.2: PHP environment check**
  - [x] 🟩 Create `website/public/api/check-env.php` diagnostic script
  - [x] 🟩 Reports: PHP version, SQLite3 extension, mail() availability, write permissions
  - [ ] 🟥 User deploys to Dreamhost to verify (BLOCKED: waiting on user)
  - [x] 🟩 Update PLAN.md

### Phase 2: Logo Design

- [x] 🟩 **2.1: Design new logo**
  - [x] 🟩 Create placeholder SVG logo with nautical/cove theme
  - [x] 🟩 Design final SVG logo (icon mark + wordmark): `logo-mark.svg`, `logo-wordmark.svg`
  - [x] 🟩 Generate favicon sizes (16, 32, 180, 192, 512) in `favicons/`
  - [x] 🟩 Generate 1024x1024 icon for iOS/Mac app: `favicons/icon-1024x1024.png`
  - [x] 🟩 Create OG image: `og-image.svg` + `og-image.png`
  - [x] 🟩 Updated BaseLayout.astro with favicon references
  - [x] 🟩 Updated Header brand with teal "Cove" accent
  - [x] 🟩 Update PLAN.md

### Phase 3: Screenshots & Video Storyboard

- [x] 🟩 **3.1: Playwright screenshot script**
  - [x] 🟩 Created `e2e/capture-screenshots.spec.ts` with `screenshot.config.ts` (separate from e2e global setup)
  - [x] 🟩 Launches app with "Personal 0.3.1" profile at 1440x900
  - [x] 🟩 Uses `electronAPI.theme.set()` for reliable light/dark toggling
  - [x] 🟩 Uses `electronAPI.project.openWindow()` for kanban window capture
  - [x] 🟩 Handles legal dialog detection/acceptance
  - [x] 🟩 Captured diverse shots:
    - `desktop-main-dark.png` — 3-panel workspace, dark mode
    - `desktop-main-light.png` — 3-panel workspace, light mode
    - `desktop-editor-light.png` — Editor with note, light mode
    - `desktop-editor-dark.png` — Editor with note, dark mode
    - `desktop-settings.png` — Settings dialog with storage directories
    - `desktop-project-dark.png` — Kanban board, dark mode
    - `desktop-project-light.png` — Kanban board, light mode
    - `desktop-hero-light.png` — Light mode with link unfurling note
  - [x] 🟩 Run: `cd packages/desktop && npx playwright test --config screenshot.config.ts`
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **3.2: iOS screenshots**
  - [x] 🟩 Built iOS app for simulator
  - [x] 🟩 Installed on iPhone 17 Pro and iPad Pro 11-inch simulators
  - [x] 🟩 Copied production SD to `/tmp/notecove-test-storage` for real content
  - [x] 🟩 Created `ScreenshotCapture.swift` XCUITest (added to Xcode project)
  - [x] 🟩 Captured iPhone note list with real notes, tags, previews
  - [x] 🟩 Captured iPhone search results
  - [x] 🟩 Captured iPad two-column layout with note list
  - [x] 🟩 Optimized all iOS screenshots (WebP + PNG at responsive sizes)
  - [x] 🟩 Integrated iPhone overlay into Hero section (hidden on mobile)
  - [x] 🟩 iPad screenshot used in "Sync Across Work & Personal" use case
  - [ ] 🟨 Note editor screenshot shows "Could not load note" (SD_ID mismatch in test mode — the registered ID doesn't match the CRDT files' SD_ID; fixing crashes due to duplicate folder keys in prod data)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **3.3: CLI screenshots**
  - [x] 🟩 Connected CLI to running Personal 0.3.1 instance
  - [x] 🟩 Created `website/scripts/capture-cli-screenshots.mjs`
  - [x] 🟩 Renders ANSI output as terminal-style SVG → PNG
  - [x] 🟩 Captured: `cli-project-list.png`, `cli-task-list.png`, `cli-note-list.png`, `cli-search.png`
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **3.4: Process & optimize desktop images**
  - [x] 🟩 Created `scripts/optimize-screenshots.mjs`
  - [x] 🟩 Added rounded corners via SVG composite masks
  - [x] 🟩 Generated WebP + PNG at 720w, 1080w, 1440w for each screenshot
  - [x] 🟩 Updated Hero.astro with responsive `<picture>` elements
  - [x] 🟩 Updated UseCases.astro with optimized responsive images
  - [x] 🟩 iOS overlay in Hero commented out (pending 3.2)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **3.5: Write video storyboard**
  - [x] 🟩 Create [VIDEO-STORYBOARD.md](./VIDEO-STORYBOARD.md)
  - [x] 🟩 Scene-by-scene breakdown: intro → editor demo → cross-platform sync → tasks/kanban → CLI → CTA
  - [x] 🟩 Duration estimates per scene
  - [x] 🟩 Notes on transitions and what to show
  - [x] 🟩 Update PLAN.md

### Phase 4: Landing Page

- [x] 🟩 **4.1: Hero section**
  - [x] 🟩 Large hero with tagline "A safe harbor for what matters"
  - [x] 🟩 Subtext explaining the value proposition
  - [x] 🟩 CTA button → invite signup
  - [x] 🟩 Hero image: responsive desktop screenshot with WebP/srcset (iOS overlay pending)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **4.2: Use cases section**
  - [x] 🟩 Design use-case card/section component
  - [x] 🟩 Implement 5 use cases with icons, descriptions, and responsive screenshots
  - [x] 🟩 Each use case: scenario description + visual showing the workflow
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **4.3: Features highlights section**
  - [x] 🟩 Grid of key features (offline-first sync, rich editor, tasks/kanban, cross-platform, privacy, search)
  - [x] 🟩 Brief descriptions with icons
  - [x] 🟩 Each feature links to its detailed documentation page
  - [x] 🟩 "Learn more" links wired to feature docs
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **4.4: Differentiator section**
  - [x] 🟩 "Why NoteCove?" comparison with alternatives (Apple Notes, Notion, Obsidian, Evernote)
  - [x] 🟩 Key differentiators: local-first, no vendor lock-in, your cloud storage
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **4.5: Video section**
  - [x] 🟩 Video embed area (placeholder until video is produced)
  - [x] 🟩 Fallback hero image for before video exists
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **4.6: Invite signup section (bottom CTA)**
  - [x] 🟩 Signup form component (name + email)
  - [x] 🟩 Client-side validation
  - [x] 🟩 Local preview mode (shows success on localhost without PHP)
  - [x] 🟩 Update PLAN.md

### Phase 5: Signup Backend

- [x] 🟩 **5.1: PHP signup handler**
  - [x] 🟩 Create `website/public/api/signup.php`
  - [x] 🟩 Accept POST with name + email
  - [x] 🟩 Validate input server-side
  - [x] 🟩 Send email notification (to configured address)
  - [x] 🟩 Store in SQLite database (`signups.db`)
  - [x] 🟩 Return JSON response
  - [x] 🟩 CORS headers for the Astro frontend
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **5.2: Local development support**
  - [x] 🟩 Created `website/LOCAL-DEV.md` with PHP local dev + screenshot capture docs
  - [x] 🟩 Fallback: form shows success toast in dev mode without PHP
  - [x] 🟩 Update PLAN.md

### Phase 6: Blog

- [x] 🟩 **6.1: Blog infrastructure**
  - [x] 🟩 Set up Astro content collection for blog posts
  - [x] 🟩 Blog index page with post cards
  - [x] 🟩 Blog post layout with date, author, reading time
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **6.2: First blog post**
  - [x] 🟩 Migrate "Why I Built NoteCove" to blog format
  - [x] 🟩 Fix notecove.ai → notecove.io link
  - [x] 🟩 Add proper metadata (date, author, description)
  - [x] 🟩 Update PLAN.md

### Phase 7: Documentation Migration

- [x] 🟩 **7.1: Docs layout & navigation**
  - [x] 🟩 Create docs layout with sidebar navigation
  - [x] 🟩 Adapt VitePress frontmatter to Astro format
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **7.2: Migrate guide pages**
  - [x] 🟩 Migrate 8 guide pages from VitePress markdown
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **7.3: Migrate feature pages**
  - [x] 🟩 Migrate 13 feature pages from VitePress markdown (index.md → overview.md)
  - [ ] 🟥 Review and flag gaps in task documentation for future update
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **7.4: Legal pages**
  - [x] 🟩 Migrate privacy policy and terms of service
  - [x] 🟩 Update PLAN.md

### Phase 8: Polish & SEO

- [x] 🟩 **8.1: SEO & metadata**
  - [x] 🟩 Open Graph tags for social sharing (in BaseLayout)
  - [x] 🟩 Sitemap generation (@astrojs/sitemap)
  - [x] 🟩 Proper page titles and descriptions
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **8.2: Responsive polish**
  - [x] 🟩 Test all pages at mobile (375px), tablet (768px), desktop (1440px) breakpoints
  - [x] 🟩 Fixed CSS @import order warning (Google Fonts must precede @tailwind directives)
  - [x] 🟩 Added collapsible docs sidebar on mobile/tablet (was showing 21+ nav links above content)
  - [x] 🟩 Created `website/scripts/responsive-audit.mjs` for automated breakpoint testing
  - [x] 🟩 Update PLAN.md

### Phase 9: Deployment

- [x] 🟩 **9.1: Update deploy script**
  - [x] 🟩 Update `deploy.sh` for Astro output directory (`dist/`)
  - [x] 🟩 Ensure PHP files are included in deployment (they're in `public/api/`, copied to `dist/api/`)
  - [x] 🟩 Exclude signups.db from rsync (so it's not deleted on redeploy)
  - [x] 🟩 Test build output
  - [x] 🟩 Update PLAN.md

## Remaining Work

1. **iOS editor screenshot** (3.2) — note editor shows "Could not load note" due to SD_ID mismatch; fixing this triggers a duplicate folder key crash in prod data
2. **Task doc gap review** (7.3) — review task feature documentation for completeness
3. **Dreamhost PHP verification** (1.2) — user deploys check-env.php

## Deferred Items

None

## Design Compliance

- No ADRs are relevant to this change (website only, no app code changes)
- Existing deploy infrastructure (Dreamhost, rsync) is preserved
- Old VitePress site preserved on `main` branch
