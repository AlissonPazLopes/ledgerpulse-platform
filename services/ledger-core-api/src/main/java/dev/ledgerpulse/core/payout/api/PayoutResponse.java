package dev.ledgerpulse.core.payout.api;

import dev.ledgerpulse.core.ledger.domain.AccountType;
import dev.ledgerpulse.core.payout.domain.PayoutMethod;
import dev.ledgerpulse.core.payout.domain.PayoutStatus;

import java.time.Instant;
import java.util.UUID;

public record PayoutResponse(
        UUID id,
        UUID merchantId,
        UUID accountId,
        AccountType accountType,
        String holderName,
        UUID ledgerTransactionId,
        long amountCents,
        long payoutFeeCents,
        long netPayoutCents,
        long accountBalanceAfterCents,
        String currency,
        PayoutMethod payoutMethod,
        String destinationKey,
        String description,
        PayoutStatus status,
        String idempotencyKey,
        String correlationId,
        Instant createdAt
) {
}
