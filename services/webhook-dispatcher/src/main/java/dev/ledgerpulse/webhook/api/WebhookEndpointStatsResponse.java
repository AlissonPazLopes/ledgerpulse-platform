package dev.ledgerpulse.webhook.api;

import dev.ledgerpulse.webhook.domain.WebhookEndpointStatus;

import java.time.Instant;
import java.util.UUID;

public record WebhookEndpointStatsResponse(
        UUID endpointId,
        UUID merchantId,
        WebhookEndpointStatus status,
        long totalDeliveries,
        long deliveredCount,
        long pendingCount,
        long retryingCount,
        long dlqCount,
        double successRatePercent,
        double averageLatencyMs,
        Instant lastDeliveredAt
) {
}
