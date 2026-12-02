CREATE TABLE ledger_core.payment_links (
    id              UUID         PRIMARY KEY,
    merchant_id     UUID         NOT NULL REFERENCES ledger_core.merchants(id),
    code            VARCHAR(32)  NOT NULL UNIQUE,
    title           VARCHAR(120) NOT NULL,
    description     VARCHAR(255) NULL,
    amount_cents    BIGINT       NOT NULL CHECK (amount_cents > 0),
    currency        VARCHAR(3)   NOT NULL DEFAULT 'BRL' CHECK (currency = 'BRL'),
    allowed_methods VARCHAR(60)  NOT NULL,
    max_uses        INTEGER      NULL CHECK (max_uses IS NULL OR max_uses > 0),
    current_uses    INTEGER      NOT NULL DEFAULT 0 CHECK (current_uses >= 0),
    status          VARCHAR(20)  NOT NULL CHECK (status IN ('ACTIVE', 'DISABLED', 'EXHAUSTED', 'EXPIRED')),
    expires_at      TIMESTAMP WITH TIME ZONE NULL,
    version         BIGINT       NOT NULL DEFAULT 0,
    created_at      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_payment_links_merchant_created
    ON ledger_core.payment_links (merchant_id, created_at DESC);

CREATE INDEX idx_payment_links_code
    ON ledger_core.payment_links (code);
