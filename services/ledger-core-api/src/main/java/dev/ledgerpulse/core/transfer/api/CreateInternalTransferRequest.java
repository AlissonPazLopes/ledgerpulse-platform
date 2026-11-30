package dev.ledgerpulse.core.transfer.api;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

import java.util.UUID;

public record CreateInternalTransferRequest(
        @NotNull(message = "sourceAccountId é obrigatório")
        UUID sourceAccountId,

        @NotNull(message = "destinationAccountId é obrigatório")
        UUID destinationAccountId,

        @Positive(message = "amountCents deve ser maior que zero")
        long amountCents,

        @NotBlank(message = "currency é obrigatório")
        @Pattern(regexp = "^[A-Z]{3}$", message = "currency deve seguir padrão ISO-4217 com 3 letras maiúsculas")
        String currency,

        @Size(max = 255, message = "description deve ter no máximo 255 caracteres")
        String description
) {
}
