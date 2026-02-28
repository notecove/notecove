# NoteCove Website

Built with Astro + Tailwind CSS.

## Dev Server

```bash
pnpm --filter @notecove/website dev
```

Runs at http://localhost:4321

## Build

```bash
pnpm --filter @notecove/website build
```

Output goes to `website/dist/`.

## Updating Screenshots

1. Drop your new PNG screenshots into `website/public/images/screenshots/`
2. Run from the `website/` directory:

```bash
cd website
node scripts/optimize-screenshots.mjs
```

This processes every PNG in that directory and outputs to `public/images/screenshots/optimized/` with:

- **3 sizes**: 720w, 1080w, 1440w (skips sizes larger than the source)
- **2 formats**: PNG + WebP for each size
- **Rounded corners** baked in

Output filenames: `{original-name}-720w.png`, `{original-name}-720w.webp`, etc.

The `<picture>` elements in components reference these optimized files.

## Deploy

Deploy script: `website/deploy.sh`

```bash
cd website
bash deploy.sh
```

This will:

1. Build the Astro site (`pnpm build`)
2. rsync `dist/` to Dreamhost (`andycsillag@thecsillags.com:~/notecove.io`)

The rsync excludes `.DS_Store`, `*.log`, and `signups.db` (the invite signup database).

Override defaults with env vars if needed:

```bash
DREAMHOST_USER=myuser DREAMHOST_HOST=myhost.com DREAMHOST_PATH=~/mysite bash deploy.sh
```

## Scripts

| Script                                | Purpose                                                  |
| ------------------------------------- | -------------------------------------------------------- |
| `scripts/optimize-screenshots.mjs`    | Generate responsive image sizes from source PNGs         |
| `scripts/capture-cli-screenshots.mjs` | Capture CLI terminal screenshots                         |
| `scripts/responsive-audit.mjs`        | Capture screenshots at mobile/tablet/desktop breakpoints |
