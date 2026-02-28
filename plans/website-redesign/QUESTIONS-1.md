# Website Redesign - Questions (Round 1)

## Relevant Design Documents

- No ADRs are directly relevant - this is a website-only change
- Existing website: `website/` directory (VitePress, deployed to Dreamhost via rsync)
- Blog post: `plans/website-redesign/Why I Built NoteCove_ Local-First in.md` - provides product positioning, target audiences, and the founder story

## Tagline

You asked for a substitute for "notes" since it's notes AND tasks. Some options:

1. **"A safe harbor for your thoughts"** - abstract, covers both
2. **"A safe harbor for your ideas"** - similar, slightly more active
3. **"A safe harbor for your work"** - broader, covers notes, tasks, projects
4. **"A safe harbor for what matters"** - emotional, broad

**Q1: Which tagline resonates, or do you have a different direction?**

4

## Framework / Tech Decision

The current site is VitePress (documentation-oriented SSG). For a marketing/landing page site that needs to "look sharp" with use-case sections, hero images, video, and a signup form, VitePress is a poor fit - it's designed for docs, not marketing pages.

Options:

1. **Keep VitePress but heavily customize** - custom Vue components for landing page, use-case sections, signup form. Docs pages stay as-is. Con: fighting the framework for marketing aesthetics.
2. **Switch to Astro** - modern SSG, great for marketing sites, supports Vue/React components, excellent static output, easy to add a PHP signup endpoint. Docs could use Starlight (Astro's doc theme) or just markdown pages.
3. **Switch to plain HTML/CSS/JS** - maximum control, no framework overhead, but more manual work for the docs section.

I'd recommend **Astro** - it's built for exactly this kind of site (marketing + docs), generates static HTML that deploys to any PHP host, and has good component support. But if you want to keep the existing VitePress docs intact and just add a landing page...

**Q2: Are you open to switching from VitePress to Astro (or similar), or do you want to stay with VitePress?**

Astro sounds like the winner

## Existing Documentation Pages

The current site has extensive documentation: 8 guide pages, 14 feature pages, 6 architecture pages.

**Q3: What should happen to the existing docs?**

- Keep them all in the new site (guide, features, architecture)?
- Keep just user-facing docs (guide, features) and drop architecture?
- Drop docs entirely for now and focus on the marketing/landing page?
- Something else?

Keep just user-facing docs (guide, features) and drop architecture. There's probably a decent amount missing here re:tasks

## Screenshots & Video

You mentioned including iOS and desktop screenshots, and possibly video.

**Q4: Do you have screenshots already, or should I build placeholder sections and you'll provide them later?** I can take screenshots programmatically from the desktop app if you point me to specific views you want shown.

I don't have screenshots already. How about this: fire up NoteCove on the Production 0.3.1 profile (id aqqnyk7661b04vc3mgw8qv0ve0) and make some guesses as to what would be interesting. Make your best educated guesses. We can work through it from there. Maybe a couple of screenshots of CLI.

**Q5: For video - are you thinking a screen recording/demo walkthrough, or something more produced? Should I just plan the placement/section for it and you'll provide the video file?**

I want you to make the video. Demo (or pretend, for the sake of making the video) replication between desktop and iOS screens, show editor features, etc. Or at least write a verbal storyboard for what the video woould have.

## Use Cases Section

You described several use cases:

1. **Personal SD** - one storage directory just for yourself
2. **Shared with SO** - share an SD with a significant other (shared grocery lists, travel plans, etc.)
3. **Workgroup SD** - team collaboration
4. **Cross-environment sync** - Google Drive for work↔personal, iCloud for Apple ecosystem

The blog post adds more personas: 5. **Writers** - novelist workflow (scratch pads, character studies, research) 6. **AI Agent collaboration** - CLI for human+AI workflows 7. **Proving authorship** - CRDT history as proof of human writing

**Q6: Should all of these be featured on the site, or do you want to focus on a subset? The blog post personas (writers, AI agents, authorship proof) feel like they could be separate pages or blog posts rather than the main landing page.**

What do you think are the most valuable? Also include those who work with AI agents (which we can do via the CLI). But take a swing at it. I'll do better if I have something to look at than if I have to come up with it myself.

## Invite Signup

You want a signup form, hosting has PHP.

**Q7: What data do you want to collect?** Just email? Name + email? Anything else?

Email and name

**Q8: Where should signups go?** Options:

- Simple PHP script that appends to a CSV file on the server
- PHP script that sends you an email notification per signup
- PHP script that stores in a SQLite database on the server
- Integration with a third-party service (Mailchimp, etc.)

For local preview, the form would just show a success message without actually submitting (or submit to a local PHP dev server if you want to test that too).

PHP script that sends me email. For local, it's fine if it sends me email also (or does something that indicates that it would). I think I also want a SQLite database too just as a backup.

## Blog Post

The "Why I Built NoteCove" piece is excellent marketing content.

**Q9: Should this be published as a blog post on the new site? If so, should we add a blog section?**

yes, have a blog

## Domain

The deploy script targets `notecove.io`, but the blog post links to `notecove.ai`.

**Q10: Which domain is the canonical one?**

notecove.io is the correct one.

## Scope of "New"

**Q11: When you say "I want a new one," do you mean:**

- A complete ground-up redesign (new framework, new design, fresh content)?
- Keep the existing content/docs but with a much better landing page and visual design?
- Something in between?

full redesign

## Verification Strategy

Since this is a website redesign (no app code changes), verification is mostly visual/manual:

| Strategy       | Details                             | Applicable?                |
| -------------- | ----------------------------------- | -------------------------- |
| Build check    | Site builds without errors          | Yes                        |
| Link check     | No broken internal links            | Yes                        |
| Visual review  | Pages look correct across viewports | Yes (manual)               |
| Signup form    | Form submits correctly              | Yes (manual with PHP)      |
| Unit/E2E tests | Automated UI tests                  | Overkill for a static site |

The main automated check would be ensuring the site builds (`pnpm build` succeeds). Everything else is visual review.
