# CSM ticket persistence — review slice

SQLite-compatible baseline migration, isolated synthetic verification only; do not apply to production yet. lib/tickets.mjs uses the libSQL execute({sql,args}) interface. No application routes import it. A subsequent protected preview must supply an independently verified server-side session and membership mapping; the pair must never be derived from client JSON. The data layer rechecks active memberships at statement execution. More preview gates: apply this migration to an isolated Turso database, use an appropriately scoped write credential there only, test duplicate retries and competing agents against that remote DB, and validate rollback/replay before enabling any traffic. Production remains read-only.

Local tests (Node 22.13+): `node --test tickets.test.mjs`.
