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
        'DISPUTE_FEE'
    ));

CREATE TABLE ledger_core.disputes (
    id                                UUID         PRIMARY KEY,
    merchant_id                       UUID         NOT NULL REFERENCES ledger_core.merchants(id),
    payment_id                        UUID         NOT NULL REFERENCES ledger_core.payments(id),
    account_id                        UUID         NOT NULL REFERENCES ledger_core.accounts(id),
    hold_ledger_transaction_id        UUID         NOT NULL REFERENCES ledger_core.ledger_transactions(id),
    resolution_ledger_transaction_id  UUID         NULL REFERENCES ledger_core.ledger_transactions(id),
    amount_cents                      BIGINT       NOT NULL CHECK (amount_cents > 0),
    dispute_fee_cents                 BIGINT       NOT NULL DEFAULT 0 CHECK (dispute_fee_cents >= 0),
    currency                          VARCHAR(3)   NOT NULL DEFAULT 'BRL' CHECK (currency = 'BRL'),
    reason_code                       VARCHAR(40)  NOT NULL CHECK (reason_code IN ('FRAUDULENT', 'DUPLICATE', 'PRODUCT_NOT_RECEIVED', 'UNRECOGNIZED', 'CREDIT_NOT_PROCESSED')),
    reason_description                VARCHAR(255) NULL,
    resolution_notes                  VARCHAR(500) NULL,
    status                            VARCHAR(20)  NOT NULL CHECK (status IN ('OPEN', 'WON', 'LOST')),
    resolved_by                       UUID         NULL REFERENCES ledger_core.users(id),
    resolved_at                       TIMESTAMP WITH TIME ZONE NULL,
    idempotency_key                   VARCHAR(128) NOT NULL,
    correlation_id                    VARCHAR(64)  NOT NULL,
    version                           BIGINT       NOT NULL DEFAULT 0,
    created_at                        TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at                        TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_disputes_merchant_idempotency UNIQUE (merchant_id, idempotency_key)
);

CREATE INDEX idx_disputes_merchant_status_created
    ON ledger_core.disputes (merchant_id, status, created_at DESC);

CREATE INDEX idx_disputes_payment_created
    ON ledger_core.disputes (payment_id, created_at DESC);
