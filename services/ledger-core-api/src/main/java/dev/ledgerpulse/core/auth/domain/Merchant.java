package dev.ledgerpulse.core.auth.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "merchants", schema = "ledger_core")
public class Merchant {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "name", nullable = false, length = 160)
    private String name;

    @Column(name = "api_key_hash", nullable = false, unique = true, length = 64)
    private String apiKeyHash;

    @Column(name = "default_fee_bps", nullable = false)
    private int defaultFeeBps;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 20)
    private MerchantStatus status;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected Merchant() {
    }

    public Merchant(
            UUID id,
            String name,
            String apiKeyHash,
            int defaultFeeBps,
            MerchantStatus status
    ) {
        this.id = id;
        this.name = name;
        this.apiKeyHash = apiKeyHash;
        this.defaultFeeBps = defaultFeeBps;
        this.status = status;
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

    public UUID getId() {
        return id;
    }

    public String getName() {
        return name;
    }

    public String getApiKeyHash() {
        return apiKeyHash;
    }

    public int getDefaultFeeBps() {
        return defaultFeeBps;
    }

    public MerchantStatus getStatus() {
        return status;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    public boolean isActive() {
        return status == MerchantStatus.ACTIVE;
    }

    public void updateStatus(MerchantStatus newStatus) {
        if (newStatus == null) {
            throw new IllegalArgumentException("status do merchant não pode ser nulo");
        }
        this.status = newStatus;
    }

    public void rotateApiKeyHash(String newApiKeyHash) {
        if (newApiKeyHash == null || newApiKeyHash.isBlank()) {
            throw new IllegalArgumentException("apiKeyHash não pode ser vazio");
        }
        this.apiKeyHash = newApiKeyHash.trim();
    }

    public String getApiKeyFingerprint() {
        if (this.apiKeyHash == null || this.apiKeyHash.length() < 8) {
            return "...";
        }
        return this.apiKeyHash.substring(0, 8) + "...";
    }
}
