package dev.ledgerpulse.core.auth.api;

import dev.ledgerpulse.core.auth.domain.UserRole;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record CreateOperatorUserRequest(
        @NotBlank(message = "name é obrigatório")
        @Size(min = 3, max = 120, message = "name deve ter entre 3 e 120 caracteres")
        String name,

        @NotBlank(message = "email é obrigatório")
        @Email(message = "email inválido")
        @Size(max = 160, message = "email deve ter no máximo 160 caracteres")
        String email,

        @NotBlank(message = "password é obrigatório")
        @Size(min = 8, max = 100, message = "password deve ter entre 8 e 100 caracteres")
        String password,

        @NotNull(message = "role é obrigatório")
        UserRole role
) {
}
