package dev.ledgerpulse.core.paymentlink.api;

import dev.ledgerpulse.core.payment.domain.PaymentMethod;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.util.List;
import java.util.UUID;

public record CreatePaymentLinkRequest(
        UUID merchantId,

        @NotBlank(message = "title é obrigatório")
        @Size(min = 3, max = 120, message = "title deve ter entre 3 e 120 caracteres")
        String title,

        @Size(max = 255, message = "description deve ter no máximo 255 caracteres")
        String description,

        @NotNull(message = "amountCents é obrigatório")
        @Min(value = 1, message = "amountCents deve ser maior que zero")
        Long amountCents,

        @NotBlank(message = "currency é obrigatório")
        @Pattern(regexp = "^[A-Z]{3}$", message = "currency deve seguir ISO-4217 com 3 letras maiúsculas")
        String currency,

        @NotEmpty(message = "allowedMethods deve conter ao menos um método")
        List<PaymentMethod> allowedMethods,

        @Min(value = 1, message = "maxUses deve ser maior que zero")
        Integer maxUses,

        @Min(value = 1, message = "expiresInHours deve ser no mínimo 1")
        @Max(value = 720, message = "expiresInHours deve ser no máximo 720")
        Integer expiresInHours
) {
}
