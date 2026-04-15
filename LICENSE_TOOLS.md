# License Key Tools

Tools for generating and managing NoteCove license keys and JWTs.

## Key Pair Generation

Generate an Ed25519 key pair (do this once per environment).

From the `packages/desktop` directory (or use the filter flag from the repo root):

```bash
pnpm license:gen-keypair --out ~/notecove-keys/
# or from repo root:
pnpm --filter @notecove/desktop license:gen-keypair --out ~/notecove-keys/
```

This writes two files:

- `notecove-license-private.jwk.json` — **keep secret**; used to sign licenses
- `notecove-license-public.jwk.json` — embed in the app as `ENTITLEMENT_PUBLIC_KEY`

To print keys to stdout instead of writing files (useful for piping):

```bash
pnpm license:gen-keypair
```

The private key file is written with `chmod 600`.

> **Note:** These tools live in `packages/desktop/tools/` and are run via `tsx`. They are
> internal developer scripts and are **not** bundled into the app.

## Signing a License

```bash
pnpm license:gen-license \
  --private-key ~/notecove-keys/notecove-license-private.jwk.json \
  --email user@example.com \
  --features bibtex \
  --type one_time
# or from repo root:
pnpm --filter @notecove/desktop license:gen-license \
  --private-key ~/notecove-keys/notecove-license-private.jwk.json \
  --email user@example.com \
  --features bibtex \
  --type one_time
```

The signed JWT is printed to stdout; license details go to stderr.

Options:

| Flag             | Default            | Description                                     |
| ---------------- | ------------------ | ----------------------------------------------- |
| `--private-key`  | _(required)_       | Path to the private key JWK JSON file           |
| `--email`        | `user@example.com` | Licensee email (displayed in the UI)            |
| `--features`     | `bibtex`           | Comma-separated feature list                    |
| `--type`         | `one_time`         | `one_time` or `subscription`                    |
| `--expires-days` | _(none = never)_   | Days until expiry; omit for a perpetual license |

## Wiring the Public Key into the App

Set the `ENTITLEMENT_PUBLIC_KEY` environment variable to the JSON contents of the public key file before launching Electron:

```bash
export ENTITLEMENT_PUBLIC_KEY=$(cat ~/notecove-keys/notecove-license-public.jwk.json)
open NoteCove.app
```

Or in a launch script:

```bash
ENTITLEMENT_PUBLIC_KEY=$(cat /path/to/notecove-license-public.jwk.json) /Applications/NoteCove.app/Contents/MacOS/NoteCove
```

## Development Mode

When running from source (`pnpm dev`), the app is unpackaged (`!app.isPackaged`) and uses **dev bypass mode**: all features are granted automatically without a key. No `ENTITLEMENT_PUBLIC_KEY` is needed.

To test real license validation locally, use `dev:gen-license` from the desktop package — it generates both a key pair and a JWT in one step:

```bash
pnpm --filter @notecove/desktop dev:gen-license \
  --email drew@notecove.app \
  --features bibtex \
  --key-file ~/notecove-dev-key.json
```

The JWT is printed to stdout (paste it into Settings → License → Activate). The public key JWK goes to stderr — set it as `ENTITLEMENT_PUBLIC_KEY` and restart with a packaged build to test end-to-end validation.

## Feature Identifiers

| Feature ID | Description         |
| ---------- | ------------------- |
| `bibtex`   | BibTeX sync support |
