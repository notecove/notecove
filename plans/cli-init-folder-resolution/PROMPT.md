CLI init folder path resolution and validation. Currently --folder only accepts folder IDs, but there's no way to get folder IDs without first init'ing with full access. Changes needed:

1. --folder should accept folder ID (crockford base32) OR folder path like "foo/bar" for nested folders. If there's a / in the folder name itself, use backslash to escape it (e.g. "my\/folder").
2. At init time, the server should validate ALL IDs/references passed: project slugs, folder IDs/paths. Return errors if anything doesn't resolve.
3. In the approval popup dialog, if IDs are passed (not paths), resolve them to human-readable names (e.g. show folder path instead of raw ID, show project name instead of just slug).
