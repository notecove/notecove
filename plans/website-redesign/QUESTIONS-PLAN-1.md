# Plan Critique Questions

## Q1: Logo / Favicon

Does NoteCove have an existing logo or icon? If not, should we design one as part of this work, or use a text-only logo for now?

It's in packages/desktop/icon I think, but designing a new one has been on my todo list for a while. So let's do that as part of this

## Q2: Screenshot Capture Method

I can't launch GUI apps directly. Options for capturing screenshots:

1. **You take them manually** - I provide a detailed shot list (views, window sizes, what content should be visible), you capture and drop them in a directory
2. **Scripted Electron screenshots** - I write a script that launches the app and uses Electron's `webContents.capturePage()` to take screenshots programmatically
3. **Combination** - Scripted for desktop, you capture iOS from simulator

Which approach do you prefer?

Seems like you could use playwright for this, no?

## Q3: Reordering

I'd like to move screenshots earlier (before landing page) so we're not building with placeholders. See critique above. Are you OK with that reordering?

That makes sense

## Q4: PHP Environment

Can you confirm:

- PHP version on Dreamhost (need 7.4+ for modern syntax)
- SQLite3 extension is available
- `mail()` function works (some hosts disable it)

It's at least 7. But produce a php file that I can drop on the site to see what's what and if it has the necessary
