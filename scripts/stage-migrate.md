# Arrow CSM: one-time staging database setup

This is an operator script, not a Vercel route or a deploy hook. It pins the exact CSM staging address and the reviewed schema SHA-256. It refuses production, other hosts, CI/Vercel, absent opt-in, and a nonempty schema. No Vercel settings, credentials or production DNS change.

1. Check out the exact reviewed draft and use Node 24. Run `node --test scripts/stage-migrate.test.mjs`.
2. Through the official Turso interface, obtain a short-lived **write token scoped only to `arrow-csm-staging`**, not a platform, group or production token. Deliver it to the operator process via an approved secret store as `CSM_STAGE_MIGRATION_TOKEN`. Do not put it in a command, commit, chat, or Vercel project.
3. From the operator shell set `CSM_STAGE_TURSO_URL=libsql://arrow-csm-staging-celestial-gemini-tptxf5.aws-eu-central-1.turso.io` and `CSM_STAGE_MIGRATION=apply-empty-csm-staging`, then run `node scripts/stage-migrate.mjs`.
4. Confirm zero rows in all four CSM tables. One fictional open→claim→resolve test runs under a savepoint and rolls back before commit. The immutable audit triggers remain intact. The migration token expires; remove it from the operator environment immediately.
5. A lost response can occur after commit. Inspect the same staging database before retrying. The script refuses a subsequent attempt when the schema exists. Do not drop tables or disable triggers to retry.

The protocol tests above run against a SQLite-backed mock; they do not prove that the hosted endpoint accepted the migration, that the public preview is enabled, or that the signed-in preview wrote a ticket. Hosted migration and signed-in preview verification must be recorded separately. Keep the preview off until an isolated fixture/cleanup path is approved.

Provider docs: [Turso SQL over HTTP](https://docs.turso.tech/sdk/http/reference), [database token scope and expiration](https://docs.turso.tech/cli/db/tokens/create).
