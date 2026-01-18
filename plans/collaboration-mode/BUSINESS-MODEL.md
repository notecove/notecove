# Collaboration Mode: Business Model

## Core Philosophy

Notecove is local-first. Your notes, your device, your data. This isn't just ideology—it creates a natural free/paid boundary:

- **Free**: Everything that works locally
- **Paid**: Everything that needs infrastructure

The upsell feels fair because users understand why it costs money.

---

## Free Tier

Everything that runs on the user's machine without Notecove servers:

| Feature                       | How it works locally                               |
| ----------------------------- | -------------------------------------------------- |
| Full note-taking              | Local storage                                      |
| Comments & suggested edits    | Local CRDT                                         |
| Sync across devices           | User's cloud drive (iCloud, Dropbox, Google Drive) |
| Document history & versioning | Local snapshots                                    |
| BYO-AI collaboration          | User provides their own API keys                   |
| Async human collaboration     | Export/import workflow                             |
| Session history               | Local storage                                      |

**The pitch**: "Notecove is free forever for personal use. No account required. No data leaves your device unless you want it to."

---

## Paid Tier: Notecove Pro

Features that require Notecove infrastructure:

### Live Collaboration

- Real-time sync (not polling cloud drives)
- See collaborator cursors/presence
- Instant updates, no refresh needed
- **Why paid**: Requires WebSocket servers, operational overhead

### Managed AI

- AI editing/review without API keys
- "Just works" - no configuration
- Access to Claude, GPT-4, etc.
- **Why paid**: Notecove pays AI providers, marks up

### Cloud Sync

- Faster, more reliable than drive polling
- Works even without iCloud/Dropbox
- Conflict resolution handled server-side
- **Why paid**: Storage and sync infrastructure

### Team Workspaces

- Shared folders with permissions
- Invite by email
- Admin controls (who can edit, who can view)
- **Why paid**: Multi-tenancy, access control logic

### Cloud Session History

- Collaboration sessions backed up to cloud
- Searchable across all devices
- Never lose review history
- **Why paid**: Cloud storage, search indexing

### Web Access

- View and edit notes from browser
- No desktop app required
- Full feature parity (or close)
- **Why paid**: Web hosting, server-side rendering

### PDF Extraction

- High-quality OCR for reference docs
- Server-side processing
- Better results than local libraries
- **Why paid**: Compute-intensive, third-party APIs

---

## Pricing Ideas

### Option A: Simple Tiers

| Tier | Price       | Includes                      |
| ---- | ----------- | ----------------------------- |
| Free | $0          | Local features, BYO-AI        |
| Pro  | $10/mo      | Everything above              |
| Team | $15/user/mo | Pro + team workspaces + admin |

### Option B: Usage-Based AI

| Tier | Price       | AI Included         |
| ---- | ----------- | ------------------- |
| Free | $0          | BYO-AI only         |
| Pro  | $8/mo       | 50 AI reviews/month |
| Pro+ | $20/mo      | Unlimited AI        |
| Team | +$5/user/mo | Add team features   |

### Option C: Feature Bundles

- **Sync Pro** ($5/mo): Cloud sync + web access
- **AI Pro** ($10/mo): Managed AI
- **Collab Pro** ($10/mo): Live collaboration + teams
- **Everything** ($20/mo): All of the above

---

## Upsell Moments

Natural points where free users see the value of upgrading:

1. **First collaboration invite**: "Want live editing instead of export/import?"
2. **AI setup friction**: "Skip API key setup - try managed AI free for 7 days"
3. **Sync delay frustration**: "Waiting for iCloud? Cloud sync is instant"
4. **Session history search**: "Find that feedback from last month - upgrade for cloud history"
5. **Team growth**: "Working with 3+ people? Team workspaces make it easier"

---

## Enterprise Tier

For organizations with compliance/security needs:

| Feature         | Description                            |
| --------------- | -------------------------------------- |
| SSO             | SAML, OIDC integration                 |
| Audit logs      | Who did what, when                     |
| Data residency  | Choose where data lives (US, EU, etc.) |
| SLA             | Uptime guarantees, priority support    |
| Custom AI       | Fine-tuned models, custom prompts      |
| Admin dashboard | Usage analytics, user management       |
| On-prem option? | Self-hosted for maximum control        |

**Pricing**: Contact sales (probably $30-50/user/mo minimum)

---

## Additional Revenue Streams

### AI Usage Overage

- Pro includes N reviews/month
- Additional usage billed per-review or per-token
- Transparent pricing: "This review cost $0.03"

### Priority AI

- Skip the queue during peak times
- Access to larger context windows
- Faster models (when available)

### Publishing

- Generate shareable public links
- Embed notes in websites
- Custom domains for published content

### Templates Marketplace

- Professional templates (grant proposals, screenplays, legal docs)
- Revenue share with template creators
- Could be free marketing tool initially

### White-Label / API

- For writing agencies, publishers, education platforms
- Notecove engine powers their product
- Per-seat or revenue share licensing

---

## Competitive Positioning

| Competitor  | Their model                 | Notecove difference                     |
| ----------- | --------------------------- | --------------------------------------- |
| Notion      | Freemium, cloud-first       | Local-first, you own your data          |
| Obsidian    | Free app, paid sync/publish | Similar philosophy, we add AI + collab  |
| Google Docs | Free (you are the product)  | Privacy-focused, AI is opt-in           |
| Scrivener   | One-time purchase           | Subscription for services, not software |
| iA Writer   | One-time purchase           | We're a platform, not just an editor    |

**Notecove's niche**: Writers who want ownership AND collaboration AND AI assistance.

---

## Open Questions

1. **Free trial duration**: 7 days? 14 days? 30 days?
2. **Grandfathering**: Early adopters get locked-in pricing?
3. **Student/education discount**: Common expectation, worth the complexity?
4. **Annual discount**: 2 months free? More?
5. **Family plan**: Share Pro across household?
6. **Lifetime deal**: One-time payment for early believers? (Risky but builds loyalty)
7. **Open source core?**: Keep editor open source, charge for services? (Obsidian model)
