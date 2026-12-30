# CI PostgreSQL image mirror

The PostgreSQL integration-test jobs use a private GHCR image rather than an anonymous external pull. These are disposable CI databases, not production.

- Official upstream: `public.ecr.aws/docker/library/postgres@sha256:8c56a5f8982cf54400049fdfa1887ac6c3894f9a3c2e1c96646a69a7b9751084`
- Mirrored AMD64 manifest: `ghcr.io/vyva-b2c/vyva-ci-postgres@sha256:73e58c1416f6a41db12def341b6ae0b2da6f279e7a8474c866ea7f81c5634986`
- PostgreSQL version: 16.16 (Debian 16.16-1.pgdg13+1)
- Verified config digest: `sha256:ed7ec702e8139f8857382358c4cdd18602c4f57bfc30e03d7f53ddc1ca3fe4e5`
- [Private publication proof](https://github.com/VYVA-b2c/vyva-2.0/actions/runs/52493284007/job/162396563592)
- [Read-only pull and exact ordered layer/config digest proof](https://github.com/VYVA-b2c/vyva-2.0/actions/runs/52493586393/job/162397594349)

Only the four PostgreSQL jobs receive `packages: read`, with the ephemeral repository workflow token as registry credentials. They retain their existing ephemeral localhost database names, health checks, migration commands and assertions. No long-lived registry or production credentials are needed.

## Maintenance

Review upstream PostgreSQL 16 patch releases and security notices regularly. Refresh using a separately approved, branch-scoped workflow with `packages: write` only for publication; pin the official source manifest digest, select linux/amd64, verify the upstream platform manifest config and ordered layers against the mirror, require private visibility, and test the mirror with a separate read-only token. Then update the four pinned references and rerun CI. Do not retain a publication workflow with broad triggers. Do not fall back to an unpinned tag or unfamiliar mirror. Keep any currently referenced package version available for historical runs; do not delete it without reviewing references.

Vercel Git auto-deployments are disabled for `main` and the CI-only validation branch; all other existing deployment rules are preserved. The owner explicitly approved keeping `main` auto-deploy disabled until the next approved release. Do not remove the `main` block or trigger a deployment without separate release approval.
