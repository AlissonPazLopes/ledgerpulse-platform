package dev.ledgerpulse.core.dispute.domain;

import dev.ledgerpulse.core.web.DomainValidationException;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "disputes", schema = "ledger_core")
public class Dispute {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "merchant_id", nullable = false, updatable = false)
    private UUID merchantId;

    @Column(name = "payment_id", nullable = false, updatable = false)
    private UUID paymentId;

    @Column(name = "account_id", nullable = false, updatable = false)
    private UUID accountId;

    @Column(name = "hold_ledger_transaction_id", nullable = false, updatable = false)
    private UUID holdLedgerTransactionId;

    @Column(name = "resolution_ledger_transaction_id")
    private UUID resolutionLedgerTransactionId;

    @Column(name = "amount_cents", nullable = false, updatable = false)
    private long amountCents;

    @Column(name = "dispute_fee_cents", nullable = false)
    private long disputeFeeCents;

    @Column(name = "currency", nullable = false, updatable = false, length = 3)
    private String currency;

    @Enumerated(EnumType.STRING)
    @Column(name = "reason_code", nullable = false, updatable = false, length = 40)
    private DisputeReasonCode reasonCode;

    @Column(name = "reason_description", updatable = false, length = 255)
    private String reasonDescription;

    @Column(name = "resolution_notes", length = 500)
    private String resolutionNotes;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 20)
    private DisputeStatus status;

    @Column(name = "resolved_by")
    private UUID resolvedBy;

    @Column(name = "resolved_at")
    private Instant resolvedAt;

    @Column(name = "idempotency_key", nullable = false, updatable = false, length = 128)
    private String idempotencyKey;

    @Column(name = "correlation_id", nullable = false, updatable = false, length = 64)
    private String correlationId;

    @Version
    @Column(name = "version", nullable = false)
    private Long version;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected Dispute() {
    }

    public Dispute(
            UUID id,
            UUID merchantId,
            UUID paymentId,
            UUID accountId,
            UUID holdLedgerTransactionId,
            long amountCents,
            String currency,
            DisputeReasonCode reasonCode,
            String reasonDescription,
            String idempotencyKey,
            String correlationId
    ) {
        if (amountCents <= 0) {
            throw new DomainValidationException("amountCents da disputa deve ser maior que zero.");
        }
        this.id = id;
        this.merchantId = merchantId;
        this.paymentId = paymentId;
        this.accountId = accountId;
        this.holdLedgerTransactionId = holdLedgerTransactionId;
        this.amountCents = amountCents;
        this.disputeFeeCents = 0L;
        this.currency = currency;
        this.reasonCode = reasonCode;
        this.reasonDescription = reasonDescription;
        this.status = DisputeStatus.OPEN;
        this.idempotencyKey = idempotencyKey;
        this.correlationId = correlationId;
    }

    @PrePersist
    void onCreate() {
        Instant now = Instant.now();
        this.createdAt = now;
        this.updatedAt = now;
    }

    @PreUpdate
    void onUpdate() {
        this.updatedAt = Instant.now();
    }

    public void resolve(
            DisputeStatus targetStatus,
            UUID resolutionLedgerTransactionId,
            long disputeFeeCents,
            String resolutionNotes,
            UUID resolvedBy,
            Instant resolvedAt
    ) {
        if (this.status != DisputeStatus.OPEN) {
            throw new IllegalStateException("Disputa " + this.id + " não está em estado OPEN.");
        }
        if (targetStatus != DisputeStatus.WON && targetStatus != DisputeStatus.LOST) {
            throw new DomainValidationException("Estado de resolução inválido: " + targetStatus);
        }
        if (disputeFeeCents < 0) {
            throw new DomainValidationException("disputeFeeCents não pode ser negativo.");
        }
        this.status = targetStatus;
        this.resolutionLedgerTransactionId = resolutionLedgerTransactionId;
        this.disputeFeeCents = disputeFeeCents;
        this.resolutionNotes = resolutionNotes;
        this.resolvedBy = resolvedBy;
        this.resolvedAt = resolvedAt;
    }

    public UUID getId() {
        return id;
    }

    public UUID getMerchantId() {
        return merchantId;
    }

    public UUID getPaymentId() {
        return paymentId;
    }

    public UUID getAccountId() {
        return accountId;
    }

    public UUID getHoldLedgerTransactionId() {
        return holdLedgerTransactionId;
    }

    public UUID getResolutionLedgerTransactionId() {
        return resolutionLedgerTransactionId;
    }

    public long getAmountCents() {
        return amountCents;
    }

    public long getDisputeFeeCents() {
        return disputeFeeCents;
    }

    public String getCurrency() {
        return currency;
    }

    public DisputeReasonCode getReasonCode() {
        return reasonCode;
    }

    public String getReasonDescription() {
        return reasonDescription;
    }

    public String getResolutionNotes() {
        return resolutionNotes;
    }

    public DisputeStatus getStatus() {
        return status;
    }

    public UUID getResolvedBy() {
        return resolvedBy;
    }

    public Instant getResolvedAt() {
        return resolvedAt;
    }

    public String getIdempotencyKey() {
        return idempotencyKey;
    }

    public String getCorrelationId() {
        return correlationId;
    }

    public Long getVersion() {
        return version;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }
}
