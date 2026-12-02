package dev.ledgerpulse.core.paymentlink.domain;

import dev.ledgerpulse.core.payment.domain.PaymentMethod;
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
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

@Entity
@Table(name = "payment_links", schema = "ledger_core")
public class PaymentLink {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "merchant_id", nullable = false, updatable = false)
    private UUID merchantId;

    @Column(name = "code", nullable = false, unique = true, updatable = false, length = 32)
    private String code;

    @Column(name = "title", nullable = false, length = 120)
    private String title;

    @Column(name = "description", length = 255)
    private String description;

    @Column(name = "amount_cents", nullable = false, updatable = false)
    private long amountCents;

    @Column(name = "currency", nullable = false, updatable = false, length = 3)
    private String currency;

    @Column(name = "allowed_methods", nullable = false, updatable = false, length = 60)
    private String allowedMethods;

    @Column(name = "max_uses", updatable = false)
    private Integer maxUses;

    @Column(name = "current_uses", nullable = false)
    private int currentUses;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 20)
    private PaymentLinkStatus status;

    @Column(name = "expires_at", updatable = false)
    private Instant expiresAt;

    @Version
    @Column(name = "version", nullable = false)
    private long version;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected PaymentLink() {
    }

    public PaymentLink(
            UUID id,
            UUID merchantId,
            String code,
            String title,
            String description,
            long amountCents,
            String currency,
            List<PaymentMethod> allowedMethods,
            Integer maxUses,
            Instant expiresAt
    ) {
        if (amountCents <= 0) {
            throw new DomainValidationException("amountCents deve ser maior que zero.");
        }
        if (maxUses != null && maxUses <= 0) {
            throw new DomainValidationException("maxUses deve ser maior que zero.");
        }
        this.id = id;
        this.merchantId = merchantId;
        this.code = code;
        this.title = title;
        this.description = description;
        this.amountCents = amountCents;
        this.currency = currency;
        this.allowedMethods = serializeAllowedMethods(allowedMethods);
        this.maxUses = maxUses;
        this.currentUses = 0;
        this.status = PaymentLinkStatus.ACTIVE;
        this.expiresAt = expiresAt;
    }

    @PrePersist
    void onCreate() {
        Instant now = Instant.now();
        if (this.createdAt == null) {
            this.createdAt = now;
        }
        if (this.updatedAt == null) {
            this.updatedAt = this.createdAt;
        }
    }

    @PreUpdate
    void onUpdate() {
        this.updatedAt = Instant.now();
    }

    private static String serializeAllowedMethods(List<PaymentMethod> methods) {
        if (methods == null || methods.isEmpty()) {
            throw new DomainValidationException("allowedMethods deve conter ao menos um método de pagamento.");
        }
        Set<PaymentMethod> unique = new LinkedHashSet<>();
        for (PaymentMethod method : methods) {
            if (method == null) {
                throw new DomainValidationException("allowedMethods não pode conter valor nulo.");
            }
            unique.add(method);
        }
        return unique.stream()
                .map(PaymentMethod::name)
                .collect(Collectors.joining(","));
    }

    public List<PaymentMethod> getAllowedMethodsList() {
        if (this.allowedMethods == null || this.allowedMethods.isBlank()) {
            return List.of();
        }
        return Arrays.stream(this.allowedMethods.split(","))
                .map(String::trim)
                .filter(token -> !token.isEmpty())
                .map(PaymentMethod::valueOf)
                .toList();
    }

    public boolean allowsMethod(PaymentMethod method) {
        return method != null && getAllowedMethodsList().contains(method);
    }

    public boolean isExpiredAt(Instant reference) {
        return this.expiresAt != null && this.expiresAt.isBefore(reference);
    }

    public void markExpired() {
        this.status = PaymentLinkStatus.EXPIRED;
        this.updatedAt = Instant.now();
    }

    public void deactivate() {
        this.status = PaymentLinkStatus.DISABLED;
        this.updatedAt = Instant.now();
    }

    public void recordCheckoutUse() {
        if (this.maxUses != null && this.currentUses >= this.maxUses) {
            this.status = PaymentLinkStatus.EXHAUSTED;
            this.updatedAt = Instant.now();
            throw new DomainValidationException("Payment link atingiu o limite máximo de utilizações.");
        }
        this.currentUses += 1;
        if (this.maxUses != null && this.currentUses >= this.maxUses) {
            this.status = PaymentLinkStatus.EXHAUSTED;
        }
        this.updatedAt = Instant.now();
    }

    public UUID getId() {
        return id;
    }

    public UUID getMerchantId() {
        return merchantId;
    }

    public String getCode() {
        return code;
    }

    public String getTitle() {
        return title;
    }

    public String getDescription() {
        return description;
    }

    public long getAmountCents() {
        return amountCents;
    }

    public String getCurrency() {
        return currency;
    }

    public Integer getMaxUses() {
        return maxUses;
    }

    public int getCurrentUses() {
        return currentUses;
    }

    public PaymentLinkStatus getStatus() {
        return status;
    }

    public Instant getExpiresAt() {
        return expiresAt;
    }

    public long getVersion() {
        return version;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }
}
