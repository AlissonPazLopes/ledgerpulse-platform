package dev.ledgerpulse.webhook.api;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;

import java.util.UUID;

public record BatchDlqReplayRequest(
        UUID merchantId,

        @Size(max = 80, message = "eventType deve ter no máximo 80 caracteres")
        String eventType,

        @Min(value = 1, message = "limit deve ser entre 1 e 100")
        @Max(value = 100, message = "limit deve ser entre 1 e 100")
        Integer limit
) {
    public static final int DEFAULT_LIMIT = 25;

    public int resolveLimit() {
        return limit != null ? limit : DEFAULT_LIMIT;
    }
}
