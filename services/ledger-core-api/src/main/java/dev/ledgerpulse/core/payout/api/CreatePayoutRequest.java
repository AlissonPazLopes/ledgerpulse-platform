package dev.ledgerpulse.core.payout.api;

import dev.ledgerpulse.core.payout.domain.PayoutMethod;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.util.UUID;

public record CreatePayoutRequest(
        @NotNull(message = "accountId é obrigatório.")
        UUID accountId,

        @NotNull(message = "amountCents é obrigatório.")
        @Min(value = 1, message = "amountCents deve ser maior que zero.")
        Long amountCents,

        @NotBlank(message = "currency é obrigatório.")
        @Pattern(regexp = "^[A-Z]{3}$", message = "currency deve seguir código ISO-4217 com 3 letras maiúsculas.")
        String currency,

        @NotNull(message = "payoutMethod é obrigatório.")
        PayoutMethod payoutMethod,

        @NotBlank(message = "destinationKey é obrigatória.")
        @Size(min = 3, max = 160, message = "destinationKey deve ter entre 3 e 160 caracteres.")
        String destinationKey,

        @Size(max = 255, message = "description deve ter no máximo 255 caracteres.")
        String description
) {
}
