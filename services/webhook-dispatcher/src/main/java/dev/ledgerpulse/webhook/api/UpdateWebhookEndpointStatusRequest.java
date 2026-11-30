package dev.ledgerpulse.webhook.api;

import dev.ledgerpulse.webhook.domain.WebhookEndpointStatus;
import jakarta.validation.constraints.NotNull;

public record UpdateWebhookEndpointStatusRequest(
        @NotNull(message = "status é obrigatório")
        WebhookEndpointStatus status
) {
}
