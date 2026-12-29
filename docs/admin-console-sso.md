# Workspace actions and Console sign-in

The companion change in `B2B-Vyva/OS-final` owns the platform session, identity links, and single-use ticket database. See its `docs/admin-console-sso.md` before activation. Keep Console authentication enabled.

An Admin user needs a valid session, an enabled profile with the administrator role, and a verified link from the Admin user ID to an active Console platform administrator. Email overrides and development headers cannot authorize a handoff. The browser submits only the canonical destination to the same-origin Admin API. The server supplies the subject. Admin cookies and bearer tokens stay on Admin.

Set `VYVA_ADMIN_HANDOFF_SECRET` only on the two production servers after review, migration and enrollment. Use a new random 32-byte value encoded as 64 lowercase hex characters. Never expose it via a Vite variable, log request bodies, or copy production credentials to previews. The trusted origins are `https://v2.vyva.life` and `https://console.vyva.life`.

Deploy Console first when authorized. Missing configuration, a denied request, failure to set a cookie or an unavailable handoff leaves the standard Console sign-in link and its exact return path intact. The directory retries once on a successful exchange. Console sessions last up to 15 minutes independently of Admin logout. Remove the Console link to revoke immediately.

Run `npx vitest run --no-file-parallelism server/routes/consoleHandoff.test.ts src/pages/admin/consoleHandoff.test.tsx src/pages/admin/WorkspaceDirectory.test.tsx src/pages/admin/AdminModulesPage.test.tsx` to check authentication, failure handling and the three action links.

## Regression coverage

The CI quality job runs both handoff suites through `npm test`, including when `DATABASE_URL` is absent. The six mock customers in `shared/consoleHandoff.fixtures.ts` define 18 distinct targets independently of the UI catalogue. Each case checks the selected product and, for Add workspace, the selected customer among multiple rows. The issuer tests use synthetic sessions and a mocked profile store. No Console credentials are needed.
