# Verification Strategy

## Automated Testing

| Strategy    | Tests                                                                       | Status   |
| ----------- | --------------------------------------------------------------------------- | -------- |
| Unit Tests  | `tools/__tests__/lint-adr-rules.test.ts` — synthetic snippets for each rule | 🟥 To Do |
| Integration | Run lint against actual codebase, verify 0 violations after fixes           | 🟥 To Do |
| CI Gate     | `tools/ci-local.js` step blocks on lint failure                             | 🟥 To Do |

## Manual Verification

| Check  | Why Manual?              | Status |
| ------ | ------------------------ | ------ |
| (none) | All checks are automated |        |

## Verification Checklist

Before marking feature complete:

- [ ] All lint rule unit tests pass
- [ ] Lint script runs clean against codebase (0 violations)
- [ ] CI integration works (step added to ci-local.js)
- [ ] test-server.ts fix doesn't break any tests
- [ ] User has reviewed the implementation
