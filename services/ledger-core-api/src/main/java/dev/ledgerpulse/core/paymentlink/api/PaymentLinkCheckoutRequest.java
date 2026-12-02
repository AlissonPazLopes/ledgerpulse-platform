package dev.ledgerpulse.core.paymentlink.api;

import dev.ledgerpulse.core.payment.domain.PaymentMethod;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record PaymentLinkCheckoutRequest(
        @NotBlank(message = "payerId é obrigatório")
        @Size(max = 120, message = "payerId deve ter no máximo 120 caracteres")
        String payerId,

        @NotNull(message = "paymentMethod é obrigatório")
        PaymentMethod paymentMethod
) {
}
