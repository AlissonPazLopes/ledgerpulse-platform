ALTER TABLE ledger_core.ledger_transactions
    DROP CONSTRAINT chk_ledger_tx_reference_type;

ALTER TABLE ledger_core.ledger_transactions
    ADD CONSTRAINT chk_ledger_tx_reference_type
    CHECK (reference_type IN ('PAYMENT_SETTLEMENT', 'PAYMENT_REFUND', 'MANUAL_ADJUSTMENT', 'MERCHANT_PAYOUT'));

CREATE TABLE ledger_core.payouts (
    id UUID PRIMARY KEY,
    merchant_id UUID NOT NULL REFERENCES ledger_core.merchants(id),
    account_id UUID NOT NULL REFERENCES ledger_core.accounts(id),
    ledger_transaction_id UUID NOT NULL REFERENCES ledger_core.ledger_transactions(id),
    amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
    payout_fee_cents BIGINT NOT NULL DEFAULT 0 CHECK (payout_fee_cents >= 0),
    net_payout_cents BIGINT NOT NULL CHECK (net_payout_cents > 0),
    currency VARCHAR(3) NOT NULL DEFAULT 'BRL' CHECK (currency = 'BRL'),
    payout_method VARCHAR(30) NOT NULL CHECK (payout_method IN ('PIX', 'BANK_TRANSFER')),
    destination_key VARCHAR(160) NOT NULL,
    description VARCHAR(255) NULL,
    status VARCHAR(30) NOT NULL CHECK (status IN ('SETTLED')),
    idempotency_key VARCHAR(128) NOT NULL,
    correlation_id VARCHAR(64) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_payouts_merchant_idempotency UNIQUE (merchant_id, idempotency_key)
);

CREATE INDEX idx_payouts_merchant_created
    ON ledger_core.payouts (merchant_id, created_at DESC);

CREATE INDEX idx_payouts_account_created
    ON ledger_core.payouts (account_id, created_at DESC);
