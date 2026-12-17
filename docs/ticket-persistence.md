# CSM ticket persistence — review slice

SQLite-compatible baseline migration, isolated synthetic verification only; do not apply to production yet. lib/tickets.mjs uses the libSQL execute({sql,args}) interface. No application routes import it. A subsequent protected preview must supply an independently verified server-side session and membership mapping; the pair must never be derived from client JSON. The data layer rechecks active memberships at statement execution. More preview gates: apply this migration to an isolated Turso database, use an appropriately scoped write credential there only, test duplicate retries and competing agents against that remote DB, and validate rollback/replay before enabling any traffic. Production remains read-only.

Local tests (Node 22.13+): `node --test tickets.test.mjs`.

## Preview-only Turso adapter
The private adapter has no HTTP route. It is constructed only for Vercel Preview with `CSM_STAGE_WRITES=1`, `CSM_STAGE_TURSO_URL` matching the exact dedicated `CSM_STAGE_TURSO_HOST` (hostname only, including any region segment), proper preview-only `CSM_STAGE_TURSO_TOKEN`, and the distinct literal `CSM_PRODUCTION_TURSO_HOST`. The production readiness token and database settings are never used by it. Apply migration and verify named parameters, foreign-key support, write routing, and replay behavior against an isolated Turso target before exposing a route. Tests exercise the server workflow entry through a mocked [Turso HTTP pipeline](https://docs.turso.tech/sdk/http/reference) backed by disposable SQLite. Production stays read-only.
