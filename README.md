# Arrow CSM

Vercel Node foundation for Arrow Customer Service Management. Public English and Arabic pages and /healthz only. This is not the ticket pilot and does not provide sign-in, ticket submission, or seeded access. /healthz explicitly reports ticketIntake=false; HTTP 200 means the public shell responds, not that a database is configured.

Run the HTTP smoke test: `node --test app.test.mjs`.

Before enabling any private workflow, provision an isolated Turso database and scoped secrets, then add production identity, tenant membership and scoped authorization, migration and protected preview checks. Keep fixtures and writable demo workflows out of production. Only enable intake after authenticated staging and rollback verification.
