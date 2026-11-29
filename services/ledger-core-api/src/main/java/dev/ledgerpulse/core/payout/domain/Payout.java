package dev.ledgerpulse.core.payout.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "payouts", schema = "ledger_core")
public class Payout {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "merchant_id", nullable = false, updatable = false)
    private UUID merchantId;

    @Column(name = "account_id", nullable = false, updatable = false)
    private UUID accountId;

    @Column(name = "ledger_transaction_id", nullable = false, updatable = false)
    private UUID ledgerTransactionId;

    @Column(name = "amount_cents", nullable = false, updatable = false)
    private long amountCents;

    @Column(name = "payout_fee_cents", nullable = false, updatable = false)
    private long payoutFeeCents;

    @Column(name = "net_payout_cents", nullable = false, updatable = false)
    private long netPayoutCents;

    @Column(name = "currency", nullable = false, updatable = false, length = 3)
    private String currency;

    @Enumerated(EnumType.STRING)
    @Column(name = "payout_method", nullable = false, updatable = false, length = 30)
    private PayoutMethod payoutMethod;

    @Column(name = "destination_key", nullable = false, updatable = false, length = 160)
    private String destinationKey;

    @Column(name = "description", updatable = false, length = 255)
    private String description;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, updatable = false, length = 30)
    private PayoutStatus status;

    @Column(name = "idempotency_key", nullable = false, updatable = false, length = 128)
    private String idempotencyKey;

    @Column(name = "correlation_id", nullable = false, updatable = false, length = 64)
    private String correlationId;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected Payout() {
    }

    public Payout(
            UUID id,
            UUID merchantId,
            UUID accountId,
            UUID ledgerTransactionId,
            long amountCents,
            long payoutFeeCents,
            long netPayoutCents,
            String currency,
            PayoutMethod payoutMethod,
            String destinationKey,
            String description,
            PayoutStatus status,
            String idempotencyKey,
            String correlationId
    ) {
        this.id = id;
        this.merchantId = merchantId;
        this.accountId = accountId;
        this.ledgerTransactionId = ledgerTransactionId;
        this.amountCents = amountCents;
        this.payoutFeeCents = payoutFeeCents;
        this.netPayoutCents = netPayoutCents;
        this.currency = currency;
        this.payoutMethod = payoutMethod;
        this.destinationKey = destinationKey;
        this.description = description;
        this.status = status;
        this.idempotencyKey = idempotencyKey;
        this.correlationId = correlationId;
    }

    @PrePersist
    void onCreate() {
        if (this.createdAt == null) {
            this.createdAt = Instant.now();
        }
    }

    public UUID getId() {
        return id;
    }

    public UUID getMerchantId() {
        return merchantId;
    }

    public UUID getAccountId() {
        return accountId;
    }

    public UUID getLedgerTransactionId() {
        return ledgerTransactionId;
    }

    public long getAmountCents() {
        return amountCents;
    }

    public long getPayoutFeeCents() {
        return payoutFeeCents;
    }

    public long getNetPayoutCents() {
        return netPayoutCents;
    }

    public String getCurrency() {
        return currency;
    }

    public PayoutMethod getPayoutMethod() {
        return payoutMethod;
    }

    public String getDestinationKey() {
        return destinationKey;
    }

    public String getDescription() {
        return description;
    }

    public PayoutStatus getStatus() {
        return status;
    }

    public String getIdempotencyKey() {
        return idempotencyKey;
    }

    public String getCorrelationId() {
        return correlationId;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
