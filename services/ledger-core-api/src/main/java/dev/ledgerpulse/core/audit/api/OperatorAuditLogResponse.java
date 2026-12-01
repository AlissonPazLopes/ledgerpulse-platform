package dev.ledgerpulse.core.audit.api;

import dev.ledgerpulse.core.audit.domain.OperatorAuditLog;

import java.time.Instant;
import java.util.UUID;

public record OperatorAuditLogResponse(
        UUID id,
        UUID actorUserId,
        String actorEmail,
        String actorRole,
        String action,
        String resourceType,
        UUID resourceId,
        String detailsJson,
        String correlationId,
        Instant createdAt
) {
    public static OperatorAuditLogResponse from(OperatorAuditLog log) {
        return new OperatorAuditLogResponse(
                log.getId(),
                log.getActorUserId(),
                log.getActorEmail(),
                log.getActorRole(),
                log.getAction(),
                log.getResourceType(),
                log.getResourceId(),
                log.getDetailsJson(),
                log.getCorrelationId(),
                log.getCreatedAt()
        );
    }
}
