package dev.ledgerpulse.webhook.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

@Entity
@Table(name = "webhook_endpoints", schema = "webhooks")
public class WebhookEndpoint {

    private static final int MAX_SUBSCRIBED_EVENTS_LENGTH = 500;

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "merchant_id", nullable = false)
    private UUID merchantId;

    @Column(name = "target_url", nullable = false, length = 500)
    private String targetUrl;

    @Column(name = "signing_secret", nullable = false, length = 255)
    private String signingSecret;

    @Column(name = "description", length = 255)
    private String description;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 20)
    private WebhookEndpointStatus status;

    @Column(name = "subscribed_events", length = 500)
    private String subscribedEvents;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected WebhookEndpoint() {
    }

    public WebhookEndpoint(
            UUID id,
            UUID merchantId,
            String targetUrl,
            String signingSecret,
            String description,
            WebhookEndpointStatus status
    ) {
        this(id, merchantId, targetUrl, signingSecret, description, status, null);
    }

    public WebhookEndpoint(
            UUID id,
            UUID merchantId,
            String targetUrl,
            String signingSecret,
            String description,
            WebhookEndpointStatus status,
            List<String> subscribedEvents
    ) {
        this.id = id;
        this.merchantId = merchantId;
        this.targetUrl = targetUrl;
        this.signingSecret = signingSecret;
        this.description = description;
        this.status = status == null ? WebhookEndpointStatus.ACTIVE : status;
        updateSubscribedEvents(subscribedEvents);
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

    public String getMaskedSecretPreview() {
        return maskSecret(this.signingSecret);
    }

    public static String maskSecret(String secret) {
        if (secret == null || secret.isBlank()) {
            return "****";
        }
        if (secret.startsWith("whsec_") && secret.length() >= 10) {
            return "whsec_****" + secret.substring(secret.length() - 4);
        }
        if (secret.length() > 8) {
            return secret.substring(0, 4) + "****" + secret.substring(secret.length() - 4);
        }
        return "****";
    }

    public void updateStatus(WebhookEndpointStatus newStatus) {
        if (newStatus == null) {
            throw new IllegalArgumentException("status não pode ser nulo");
        }
        this.status = newStatus;
    }

    public void rotateSigningSecret(String newSigningSecret) {
        if (newSigningSecret == null || newSigningSecret.isBlank()) {
            throw new IllegalArgumentException("signingSecret não pode ser vazio");
        }
        this.signingSecret = newSigningSecret.trim();
    }

    public List<String> getSubscribedEventsList() {
        if (this.subscribedEvents == null || this.subscribedEvents.isBlank()) {
            return List.of();
        }
        return Arrays.stream(this.subscribedEvents.split(","))
                .map(String::trim)
                .filter(item -> !item.isEmpty())
                .toList();
    }

    public void updateSubscribedEvents(List<String> events) {
        if (events == null || events.isEmpty()) {
            this.subscribedEvents = null;
            return;
        }
        Set<String> normalized = new LinkedHashSet<>();
        for (String raw : events) {
            if (raw == null || raw.isBlank()) {
                throw new IllegalArgumentException("subscribedEvents não pode conter valor vazio");
            }
            String trimmed = raw.trim();
            if (trimmed.indexOf(',') >= 0) {
                throw new IllegalArgumentException("Tipo de evento não pode conter vírgula");
            }
            normalized.add(trimmed);
        }
        String joined = String.join(",", normalized);
        if (joined.length() > MAX_SUBSCRIBED_EVENTS_LENGTH) {
            throw new IllegalArgumentException("subscribedEvents excede o limite de 500 caracteres");
        }
        this.subscribedEvents = joined;
    }

    public boolean subscribesTo(String eventType) {
        if (this.subscribedEvents == null || this.subscribedEvents.isBlank()) {
            return true;
        }
        if (eventType == null || eventType.isBlank()) {
            return false;
        }
        return getSubscribedEventsList().contains(eventType.trim());
    }

    public UUID getId() {
        return id;
    }

    public UUID getMerchantId() {
        return merchantId;
    }

    public String getTargetUrl() {
        return targetUrl;
    }

    public String getSigningSecret() {
        return signingSecret;
    }

    public String getDescription() {
        return description;
    }

    public WebhookEndpointStatus getStatus() {
        return status;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }
}
