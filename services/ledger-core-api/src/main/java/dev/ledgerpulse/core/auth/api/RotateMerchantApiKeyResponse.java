package dev.ledgerpulse.core.auth.api;

import java.time.Instant;
import java.util.UUID;

public record RotateMerchantApiKeyResponse(
        UUID merchantId,
        String name,
        String apiKey,
        String apiKeyFingerprint,
        Instant rotatedAt
) {
}
