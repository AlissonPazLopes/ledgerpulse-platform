ALTER TABLE ledger_core.ledger_transactions
    DROP CONSTRAINT chk_ledger_tx_reference_type;

ALTER TABLE ledger_core.ledger_transactions
    ADD CONSTRAINT chk_ledger_tx_reference_type
    CHECK (reference_type IN (
        'PAYMENT_SETTLEMENT',
        'PAYMENT_REFUND',
        'MANUAL_ADJUSTMENT',
        'MERCHANT_PAYOUT',
        'DISPUTE_HOLD',
        'DISPUTE_RELEASE',
        'DISPUTE_FEE',
        'INTERNAL_TRANSFER'
    ));

CREATE TABLE ledger_core.internal_transfers (
    id                      UUID         PRIMARY KEY,
    source_account_id       UUID         NOT NULL REFERENCES ledger_core.accounts(id),
    destination_account_id  UUID         NOT NULL REFERENCES ledger_core.accounts(id),
    ledger_transaction_id   UUID         NOT NULL REFERENCES ledger_core.ledger_transactions(id),
    amount_cents            BIGINT       NOT NULL CHECK (amount_cents > 0),
    currency                VARCHAR(3)   NOT NULL DEFAULT 'BRL' CHECK (currency = 'BRL'),
    description             VARCHAR(255) NULL,
    initiated_by            UUID         NOT NULL REFERENCES ledger_core.users(id),
    idempotency_key         VARCHAR(128) NOT NULL,
    correlation_id          VARCHAR(64)  NOT NULL,
    version                 BIGINT       NOT NULL DEFAULT 0,
    created_at              TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_internal_transfers_distinct_accounts CHECK (source_account_id <> destination_account_id),
    CONSTRAINT uq_internal_transfers_scope_idempotency UNIQUE (source_account_id, idempotency_key)
);

CREATE INDEX idx_internal_transfers_source_created
    ON ledger_core.internal_transfers (source_account_id, created_at DESC);

CREATE INDEX idx_internal_transfers_dest_created
    ON ledger_core.internal_transfers (destination_account_id, created_at DESC);
