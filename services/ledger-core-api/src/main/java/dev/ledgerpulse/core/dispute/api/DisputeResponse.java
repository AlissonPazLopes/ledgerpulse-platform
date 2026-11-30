package dev.ledgerpulse.core.dispute.api;

import dev.ledgerpulse.core.dispute.domain.DisputeReasonCode;
import dev.ledgerpulse.core.dispute.domain.DisputeStatus;

import java.time.Instant;
import java.util.UUID;

public record DisputeResponse(
        UUID id,
        UUID merchantId,
        UUID paymentId,
        UUID accountId,
        UUID holdLedgerTransactionId,
        UUID resolutionLedgerTransactionId,
        long amountCents,
        long disputeFeeCents,
        String currency,
        DisputeReasonCode reasonCode,
        String reasonDescription,
        String resolutionNotes,
        DisputeStatus status,
        UUID resolvedBy,
        Instant resolvedAt,
        String idempotencyKey,
        String correlationId,
        Instant createdAt,
        Instant updatedAt
) {
}
