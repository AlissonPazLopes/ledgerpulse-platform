package dev.ledgerpulse.core.auth.api;

import dev.ledgerpulse.core.auth.domain.MerchantStatus;

import java.time.Instant;
import java.util.UUID;

public record CreateMerchantResponse(
        UUID id,
        String name,
        int defaultFeeBps,
        MerchantStatus status,
        UUID primaryAccountId,
        String apiKey,
        String apiKeyFingerprint,
        Instant createdAt
) {
}
