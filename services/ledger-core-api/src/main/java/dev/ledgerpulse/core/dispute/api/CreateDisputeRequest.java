package dev.ledgerpulse.core.dispute.api;

import dev.ledgerpulse.core.dispute.domain.DisputeReasonCode;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

import java.util.UUID;

public record CreateDisputeRequest(
        @NotNull(message = "paymentId é obrigatório")
        UUID paymentId,

        @Positive(message = "amountCents deve ser maior que zero")
        long amountCents,

        @NotNull(message = "reasonCode é obrigatório")
        DisputeReasonCode reasonCode,

        @Size(max = 255, message = "reasonDescription deve ter no máximo 255 caracteres")
        String reasonDescription
) {
}
