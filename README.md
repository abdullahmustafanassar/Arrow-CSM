# Arrow CSM

Vercel Node foundation for Arrow Customer Service Management. Public English and Arabic pages and /healthz only. This is not the ticket pilot and does not provide sign-in, ticket submission, or seeded access. /healthz explicitly reports ticketIntake=false; HTTP 200 means the public shell responds, not that a database is configured.

Run the HTTP smoke test: `node --test app.test.mjs`.

Before enabling any private workflow, provision an isolated Turso database and scoped secrets, then add production identity, tenant membership and scoped authorization, migration and protected preview checks. Keep fixtures and writable demo workflows out of production. Only enable intake after authenticated staging and rollback verification.

## Operations readiness

In Vercel set the scoped read-only `TURSO_AUTH_TOKEN`, matching `TURSO_DATABASE_URL`, and a unique random `CSM_READINESS_TOKEN` (32 or more URL-safe characters) as server secrets. Only the bearer-authenticated /readyz check invokes the provider; without the check key or with an incorrect key it responds like an unknown route. Do not paste the readiness credential in a query string or in screenshots/logs. Only /readyz 200 with `{"status":"ready"}` verifies connectivity. /healthz remains public and independent. This check does not run migrations or enable ticket intake.

Turso protocol reference: https://docs.turso.tech/sdk/http/reference
