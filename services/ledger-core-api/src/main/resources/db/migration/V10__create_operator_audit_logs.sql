CREATE TABLE ledger_core.operator_audit_logs (
    id              UUID         PRIMARY KEY,
    actor_user_id   UUID         NULL REFERENCES ledger_core.users(id),
    actor_email     VARCHAR(160) NOT NULL,
    actor_role      VARCHAR(30)  NOT NULL,
    action          VARCHAR(60)  NOT NULL,
    resource_type   VARCHAR(40)  NOT NULL,
    resource_id     UUID         NULL,
    details_json    TEXT         NOT NULL,
    correlation_id  VARCHAR(64)  NOT NULL,
    created_at      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_audit_logs_created
    ON ledger_core.operator_audit_logs (created_at DESC);

CREATE INDEX idx_audit_logs_action_created
    ON ledger_core.operator_audit_logs (action, created_at DESC);

CREATE INDEX idx_audit_logs_resource
    ON ledger_core.operator_audit_logs (resource_type, resource_id, created_at DESC);
