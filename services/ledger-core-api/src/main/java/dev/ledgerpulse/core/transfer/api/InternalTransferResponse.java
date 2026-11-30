package dev.ledgerpulse.core.transfer.api;

import dev.ledgerpulse.core.ledger.domain.AccountType;

import java.time.Instant;
import java.util.UUID;

public record InternalTransferResponse(
        UUID id,
        UUID sourceAccountId,
        AccountType sourceAccountType,
        String sourceHolderName,
        UUID destinationAccountId,
        AccountType destinationAccountType,
        String destinationHolderName,
        UUID ledgerTransactionId,
        long amountCents,
        long sourceBalanceAfterCents,
        long destinationBalanceAfterCents,
        String currency,
        String description,
        UUID initiatedBy,
        String idempotencyKey,
        String correlationId,
        Instant createdAt
) {
}
