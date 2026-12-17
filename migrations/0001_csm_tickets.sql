PRAGMA foreign_keys = ON;
CREATE TABLE csm_tenants (id TEXT PRIMARY KEY);
CREATE TABLE csm_memberships (
 tenant_id TEXT NOT NULL REFERENCES csm_tenants(id), principal_id TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('customer','agent')), active INTEGER NOT NULL CHECK(active IN (0,1)),
 PRIMARY KEY(tenant_id, principal_id)
);
CREATE TABLE csm_tickets (
 tenant_id TEXT NOT NULL, ticket_id TEXT NOT NULL, customer_id TEXT NOT NULL, request_key TEXT NOT NULL,
 category TEXT NOT NULL CHECK(category IN ('billing','technical','general')),
 subject TEXT NOT NULL CHECK(length(trim(subject)) BETWEEN 1 AND 100),
 body TEXT NOT NULL CHECK(length(trim(body)) BETWEEN 1 AND 2000),
 state TEXT NOT NULL CHECK(state IN ('open','claimed','resolved')) DEFAULT 'open',
 assignee_id TEXT, resolution TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(tenant_id,ticket_id), UNIQUE(tenant_id,customer_id,request_key),
 FOREIGN KEY(tenant_id,customer_id) REFERENCES csm_memberships(tenant_id,principal_id),
 FOREIGN KEY(tenant_id,assignee_id) REFERENCES csm_memberships(tenant_id,principal_id),
 CHECK((state='open' AND assignee_id IS NULL AND resolution IS NULL)
    OR (state='claimed' AND assignee_id IS NOT NULL AND resolution IS NULL)
    OR (state='resolved' AND assignee_id IS NOT NULL AND resolution IS NOT NULL AND length(trim(resolution)) BETWEEN 1 AND 1000))
);
CREATE INDEX csm_ticket_queue ON csm_tickets(tenant_id,state,category,created_at,ticket_id);
CREATE INDEX csm_customer_history ON csm_tickets(tenant_id,customer_id,created_at,ticket_id);
CREATE TABLE csm_ticket_history (
 tenant_id TEXT NOT NULL, ticket_id TEXT NOT NULL,
 event TEXT NOT NULL CHECK(event IN ('open','claimed','resolved')), actor_id TEXT NOT NULL,
 occurred_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(tenant_id,ticket_id,event),
 FOREIGN KEY(tenant_id,ticket_id) REFERENCES csm_tickets(tenant_id,ticket_id),
 FOREIGN KEY(tenant_id,actor_id) REFERENCES csm_memberships(tenant_id,principal_id)
);
CREATE TRIGGER csm_ticket_open_history AFTER INSERT ON csm_tickets BEGIN
 INSERT INTO csm_ticket_history(tenant_id,ticket_id,event,actor_id) VALUES (NEW.tenant_id,NEW.ticket_id,'open',NEW.customer_id);
END;
CREATE TRIGGER csm_ticket_guard BEFORE UPDATE ON csm_tickets WHEN NOT (
 OLD.tenant_id=NEW.tenant_id AND OLD.ticket_id=NEW.ticket_id AND OLD.customer_id=NEW.customer_id
 AND OLD.request_key=NEW.request_key AND OLD.category=NEW.category AND OLD.subject=NEW.subject
 AND OLD.body=NEW.body AND OLD.created_at=NEW.created_at
 AND ((OLD.state='open' AND NEW.state='claimed') OR (OLD.state='claimed' AND NEW.state='resolved' AND OLD.assignee_id=NEW.assignee_id))
) BEGIN SELECT RAISE(ABORT,'invalid ticket transition'); END;
CREATE TRIGGER csm_ticket_change_history AFTER UPDATE ON csm_tickets BEGIN
 INSERT INTO csm_ticket_history(tenant_id,ticket_id,event,actor_id) VALUES (NEW.tenant_id,NEW.ticket_id,NEW.state,NEW.assignee_id);
END;
CREATE TRIGGER csm_ticket_history_no_update BEFORE UPDATE ON csm_ticket_history BEGIN SELECT RAISE(ABORT,'history cannot be modified'); END;
CREATE TRIGGER csm_ticket_history_no_delete BEFORE DELETE ON csm_ticket_history BEGIN SELECT RAISE(ABORT,'history cannot be deleted'); END;
