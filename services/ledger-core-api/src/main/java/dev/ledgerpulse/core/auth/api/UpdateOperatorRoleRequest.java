package dev.ledgerpulse.core.auth.api;

import dev.ledgerpulse.core.auth.domain.UserRole;
import jakarta.validation.constraints.NotNull;

public record UpdateOperatorRoleRequest(
        @NotNull(message = "role é obrigatório")
        UserRole role
) {
}
