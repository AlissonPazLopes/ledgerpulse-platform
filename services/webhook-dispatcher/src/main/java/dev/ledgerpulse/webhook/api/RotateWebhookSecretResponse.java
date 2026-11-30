package dev.ledgerpulse.webhook.api;

import java.time.Instant;
import java.util.UUID;

public record RotateWebhookSecretResponse(
        UUID endpointId,
        UUID merchantId,
        String signingSecret,
        String secretPreview,
        Instant rotatedAt
) {
}
