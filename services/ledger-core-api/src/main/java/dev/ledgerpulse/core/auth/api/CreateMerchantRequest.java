package dev.ledgerpulse.core.auth.api;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record CreateMerchantRequest(
        @NotBlank(message = "name é obrigatório")
        @Size(min = 3, max = 160, message = "name deve ter entre 3 e 160 caracteres")
        String name,

        @NotNull(message = "defaultFeeBps é obrigatório")
        @Min(value = 0, message = "defaultFeeBps deve ser entre 0 e 10000")
        @Max(value = 10000, message = "defaultFeeBps deve ser entre 0 e 10000")
        Integer defaultFeeBps
) {
}
