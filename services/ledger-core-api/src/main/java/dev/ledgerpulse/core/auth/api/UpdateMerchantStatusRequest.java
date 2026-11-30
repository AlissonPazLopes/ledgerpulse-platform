package dev.ledgerpulse.core.auth.api;

import dev.ledgerpulse.core.auth.domain.MerchantStatus;
import jakarta.validation.constraints.NotNull;

public record UpdateMerchantStatusRequest(
        @NotNull(message = "status é obrigatório")
        MerchantStatus status
) {
}
