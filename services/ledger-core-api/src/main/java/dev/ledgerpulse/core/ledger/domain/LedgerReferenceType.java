package dev.ledgerpulse.core.ledger.domain;

public enum LedgerReferenceType {
    PAYMENT_SETTLEMENT,
    PAYMENT_REFUND,
    MANUAL_ADJUSTMENT,
    MERCHANT_PAYOUT,
    DISPUTE_HOLD,
    DISPUTE_RELEASE,
    DISPUTE_FEE,
    INTERNAL_TRANSFER
}
