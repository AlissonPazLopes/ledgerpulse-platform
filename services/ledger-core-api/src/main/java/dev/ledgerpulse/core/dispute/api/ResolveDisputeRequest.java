package dev.ledgerpulse.core.dispute.api;

import dev.ledgerpulse.core.dispute.domain.DisputeOutcome;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record ResolveDisputeRequest(
        @NotNull(message = "outcome é obrigatório")
        DisputeOutcome outcome,

        @NotBlank(message = "resolutionNotes é obrigatório")
        @Size(min = 3, max = 500, message = "resolutionNotes deve ter entre 3 e 500 caracteres")
        String resolutionNotes,

        Boolean applyDisputeFee
) {
}
