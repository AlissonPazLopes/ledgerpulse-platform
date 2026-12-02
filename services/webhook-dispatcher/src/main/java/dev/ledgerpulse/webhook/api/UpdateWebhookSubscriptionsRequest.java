package dev.ledgerpulse.webhook.api;

import jakarta.validation.constraints.NotNull;

import java.util.List;

public record UpdateWebhookSubscriptionsRequest(
        @NotNull(message = "subscribedEvents é obrigatório")
        List<String> subscribedEvents
) {
}
