package dev.ledgerpulse.webhook.api;

import java.time.Instant;
import java.util.UUID;

public record WebhookTestPingResponse(
        UUID endpointId,
        String targetUrl,
        boolean delivered,
        Integer httpStatus,
        long latencyMs,
        String signatureHeader,
        String errorMessage,
        Instant testedAt
) {
}
