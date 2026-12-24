# Website Local Development

## Quick Start

```bash
# From repo root
pnpm --filter @notecove/website dev
```

This starts the Astro dev server at `http://localhost:4321`.

## Signup Form (PHP Backend)

The signup form on the landing page submits to `/api/signup.php`. In local development, the form detects `localhost` and shows a success message without making a real API call.

### Testing with PHP Locally

If you want to test the actual PHP backend:

1. Start the PHP server in a separate terminal:

   ```bash
   cd website/public
   php -S localhost:8080
   ```

2. Update the form's API URL in `src/components/SignupForm.astro` to point to `http://localhost:8080/api/signup.php` temporarily.

3. The PHP handler (`public/api/signup.php`) will:
   - Store signups in `public/api/signups.db` (SQLite)
   - Attempt to send an email notification (may fail locally without a mail server)

### Environment Check

Deploy `public/api/check-env.php` to your hosting to verify PHP capabilities:

- PHP version (requires 7.0+)
- SQLite3 extension
- PDO SQLite driver
- `mail()` function availability
- Directory write permissions

## Building for Production

```bash
pnpm --filter @notecove/website build
```

Output goes to `website/dist/`. Deploy with:

```bash
cd website && bash deploy.sh
```

## Screenshot Capture

Desktop screenshots are captured via Playwright from the desktop app:

```bash
cd packages/desktop
npx playwright test --config screenshot.config.ts
```

This launches NoteCove with the "Personal 0.3.1" profile and captures screenshots to `website/public/images/screenshots/`.

To regenerate optimized versions (WebP, responsive sizes):

```bash
cd website
node scripts/optimize-screenshots.mjs
```
