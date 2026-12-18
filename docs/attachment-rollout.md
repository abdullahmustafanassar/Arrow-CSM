# Private ticket attachments: release gate

The pilot queue does not accept files today. Add Dropzone first to the customer ticket composer and the agent reply composer. Keep private internal-note attachments invisible to customers even if they can read the ticket. The native picker must remain usable without drag/drop, and selecting files must not upload them before the author confirms.

On every upload, download and delete, confirm the caller's current organization membership and their access to the associated ticket or message. Re-check on download rather than relying on the link used at upload. Store bytes privately and assign an opaque object key scoped by organization and ticket. Keep attachment data out of list responses. Allow PDF, PNG and JPEG based on server-side content checking; image-only surfaces accept PNG/JPEG. Add per-file and per-ticket limits, safe filenames, download-only delivery for documents, and audited deletion.

Before enabling it, verify protected staging with fictional tickets and role/visibility checks: own customer ticket, other customer, other organization, authorized agent, private note, revoked member, inconsistent file type, size cap, repeat submit and removed file. Delete test objects and verify no orphans. No change to public intake or production configuration is included here.
