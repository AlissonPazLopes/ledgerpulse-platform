package dev.ledgerpulse.core.auth.api;

import dev.ledgerpulse.core.auth.domain.UserStatus;
import jakarta.validation.constraints.NotNull;

public record UpdateOperatorStatusRequest(
        @NotNull(message = "status é obrigatório")
        UserStatus status
) {
}
