package dev.ledgerpulse.core.outbox;

public record OutboxSummaryResponse(
        long totalEvents,
        long pendingCount,
        long publishedCount,
        long failedCount
) {
}
