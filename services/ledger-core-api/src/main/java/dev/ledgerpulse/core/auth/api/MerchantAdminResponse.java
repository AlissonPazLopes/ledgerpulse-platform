package dev.ledgerpulse.core.auth.api;

import dev.ledgerpulse.core.auth.domain.MerchantStatus;

import java.time.Instant;
import java.util.UUID;

public record MerchantAdminResponse(
        UUID id,
        String name,
        int defaultFeeBps,
        MerchantStatus status,
        String apiKeyFingerprint,
        Instant createdAt,
        Instant updatedAt
) {
}
