# Workspace administration

Use **Admin → Workspaces → Hospital Discharge** or the Hospital Discharge shortcut on the dashboard. The directory uses the same component and Console API for every solution. The Business console cards retain their existing application and setup links.

## Ownership

- Central Admin owns navigation, search, filters and display. The standard route is `/admin?module=workspaces&vertical=post_discharge`. The unguarded development preview never loads customer records.
- Console owns customer and workspace records, provisioning, membership, invitations, usage and audit. A central Admin role alone does not grant platform access. Sign in to Console with an active platform administrator identity.
- One row represents one workspace. Deployment (setup, pilot or live), workspace status and onboarding readiness are separate. Counts reflect the account type, workspace status and search term across pages. Customers are selected by default.
- Configure workspace opens the exact account and workspace. Add workspace opens the existing customer form and uses the account's primary product, plan capacity and setup safeguards. New customer starts registration with the chosen solution.
- People and access, account activity and usage are customer-wide. Usage links apply to active customer accounts. Returning to the directory refreshes the data.

## Extending the catalogue

Keep `src/pages/admin/workspaceAdmin.ts` aligned with Console's `PLATFORM_PRODUCTS`. Use the product key for routing. Console resolves the database vertical ID. Add solution-specific setup fields to the Console onboarding profile. Reuse the directory, registration path and access checks.

## Release and verification

Release Console's read-only `GET /api/v1/platform/workspace-directory` and account deep links before enabling the Admin update. The endpoint accepts credentialed browser reads from `https://v2.vyva.life` and uses the existing Console session. No data migration or shared service key is needed. Other origins should use the customer list in Console.

Smoke-test with an authorised platform administrator and a test customer with two workspaces. Confirm distinct readiness and module settings, account-wide invitations and history, the preselected usage account and the existing Add workspace form. Check that opening the form creates nothing. Test the signed-out state and switch solutions to confirm results never carry over.
