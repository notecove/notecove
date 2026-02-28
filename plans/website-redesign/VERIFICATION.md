# Verification Strategy

## Automated Testing

| Strategy    | Tests                                                     | Status   |
| ----------- | --------------------------------------------------------- | -------- |
| Build check | `pnpm --filter @notecove/website build` succeeds          | 🟥 To Do |
| Link check  | Internal links resolve (Astro build catches broken links) | 🟥 To Do |
| PHP syntax  | `php -l` on signup.php                                    | 🟥 To Do |

## Manual Verification

| Check                          | Why Manual?                              | Status   |
| ------------------------------ | ---------------------------------------- | -------- |
| Visual review at 3 breakpoints | Design quality requires human judgment   | 🟥 To Do |
| Signup form submission         | Requires PHP server + email delivery     | 🟥 To Do |
| Screenshot quality             | Subjective assessment of captured images | 🟥 To Do |

## Verification Checklist

Before marking feature complete:

- [ ] Site builds without errors
- [ ] All internal links work
- [ ] Responsive at mobile/tablet/desktop
- [ ] Signup form works (PHP server)
- [ ] Blog post renders correctly
- [ ] Docs pages migrated and navigable
- [ ] User has reviewed and approved visual design
