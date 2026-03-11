# Prompt

Move CLI authorizations from shared JSON file to per-profile SQLite database. Currently cli-authorizations.json is a shared file that gets corrupted/deleted by e2e tests and causes intermittent 401 errors. Each profile's DB should store its own CLI auth entries in a new cli_authorizations table (schema migration v31). Update the auth store, CLI server middleware, auth handler, and e2e tests.
