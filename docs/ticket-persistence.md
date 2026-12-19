# CSM ticket persistence — review slice

SQLite-compatible baseline migration, isolated synthetic verification only; do not apply to production yet. lib/tickets.mjs uses the libSQL execute({sql,args}) interface. No application routes import it. A subsequent protected preview must supply an independently verified server-side session and membership mapping; the pair must never be derived from client JSON. The data layer rechecks active memberships at statement execution. More preview gates: apply this migration to an isolated Turso database, use an appropriately scoped write credential there only, test duplicate retries and competing agents against that remote DB, and validate rollback/replay before enabling any traffic. Production remains read-only.

Local tests (Node 22.13+): `node --test tickets.test.mjs`.

## Preview-only Turso adapter
The private adapter has no HTTP route. It is constructed only for Vercel Preview with `CSM_STAGE_WRITES=1`, `CSM_STAGE_TURSO_URL` matching the exact dedicated `CSM_STAGE_TURSO_HOST` (hostname only, including any region segment), proper preview-only `CSM_STAGE_TURSO_TOKEN`, and the distinct literal `CSM_PRODUCTION_TURSO_HOST`. The production readiness token and database settings are never used by it. Apply migration and verify named parameters, foreign-key support, write routing, and replay behavior against an isolated Turso target before exposing a route. Tests exercise the server workflow entry through a mocked [Turso HTTP pipeline](https://docs.turso.tech/sdk/http/reference) backed by disposable SQLite. Production stays read-only.

## Signed-in fixture reviewer entry

Keep Vercel Preview SSO enabled. The application does not issue tokens or offer a login; trusted operators authenticate independently through the protected preview and send a separate signed fixture reviewer token to POST /preview/tickets. Set these only for the exact review branch: `CSM_PREVIEW_TICKETS=1`, `CSM_PREVIEW_HOST` to its exact canonical Vercel hostname (no scheme), `CSM_REVIEWER_KEY` to a base64url-encoded 32-byte random key, and `CSM_REVIEWER_MEMBERS` to an explicit server-side JSON mapping of synthetic reviewer subject to object with tenantId, principalId and role. Use fixture identifiers prefixed with fixture- for all three. All prior stage database settings remain required. The Vercel runtime must report Preview and Git branch review/private-ticket-queue. Application bearer tokens use HS256, typ JWT, iss arrow-csm-review, aud arrow-csm-preview-tickets, sub the reviewer subject, and numeric iat and exp (lifetime at most 300 seconds). No token history, passwords, public signup, or production activation. POST supports submit, read, claim and resolve with tenant/role never accepted from JSON. No rollout until authenticated hosted verification and isolated stage migration. Do not put secrets in command history or screenshots.

## Ticket queue (private preview only)

- `{action:"list",category:"billing"}` lists open tickets in the agent's active organization. A category is required for agents (billing, technical or general).
- `{action:"list"}` lists only the active customer's own tickets, including claimed and resolved tickets. Each response omits ticket bodies, resolution text and assignee IDs; detail still uses the existing authorized read action.
- Pass the response's `nextCursor` unchanged with the same filters to request the next page. Ordering is newest creation time first, with ticket ID as a stable tie-breaker. A page returns at most 20 results. Active membership is checked again in each SQL statement.
- No migration is required. This does not create a customer sign-in screen or change production. Tests use local SQLite and a Turso HTTP protocol fixture; verify the deployed handler against isolated Turso before enabling the pilot.

- An agent can submit `{action:"list",category:"billing",queue:"mine"}` for currently claimed tickets assigned to their own active session, using the same page and field limits. The filter does not change the public site or grant access to another assignee's queue.
