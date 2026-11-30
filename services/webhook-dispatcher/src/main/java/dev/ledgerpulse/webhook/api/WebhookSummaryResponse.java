package dev.ledgerpulse.webhook.api;

public record WebhookSummaryResponse(
        long totalEndpoints,
        long activeEndpoints,
        long pausedEndpoints,
        long totalDeliveries,
        long deliveredCount,
        long pendingCount,
        long retryingCount,
        long dlqCount,
        double averageLatencyMs
) {
}
