package dev.ledgerpulse.core.outbox;

import java.time.Instant;
import java.util.UUID;

public record OutboxEventResponse(
        UUID id,
        String aggregateType,
        UUID aggregateId,
        UUID merchantId,
        String eventType,
        String correlationId,
        OutboxStatus status,
        int attempts,
        String lastError,
        Instant createdAt,
        Instant publishedAt
) {
    public static OutboxEventResponse from(OutboxEvent event) {
        return new OutboxEventResponse(
                event.getId(),
                event.getAggregateType(),
                event.getAggregateId(),
                event.getMerchantId(),
                event.getEventType(),
                event.getCorrelationId(),
                event.getStatus(),
                event.getAttempts(),
                event.getLastError(),
                event.getCreatedAt(),
                event.getPublishedAt()
        );
    }
}
