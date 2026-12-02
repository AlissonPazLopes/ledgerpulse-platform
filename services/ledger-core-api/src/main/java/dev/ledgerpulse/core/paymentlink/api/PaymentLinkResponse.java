package dev.ledgerpulse.core.paymentlink.api;

import dev.ledgerpulse.core.payment.domain.PaymentMethod;
import dev.ledgerpulse.core.paymentlink.domain.PaymentLink;
import dev.ledgerpulse.core.paymentlink.domain.PaymentLinkStatus;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record PaymentLinkResponse(
        UUID id,
        UUID merchantId,
        String code,
        String title,
        String description,
        long amountCents,
        String currency,
        List<PaymentMethod> allowedMethods,
        Integer maxUses,
        int currentUses,
        PaymentLinkStatus status,
        Instant expiresAt,
        Instant createdAt,
        Instant updatedAt
) {
    public static PaymentLinkResponse from(PaymentLink link) {
        return new PaymentLinkResponse(
                link.getId(),
                link.getMerchantId(),
                link.getCode(),
                link.getTitle(),
                link.getDescription(),
                link.getAmountCents(),
                link.getCurrency(),
                link.getAllowedMethodsList(),
                link.getMaxUses(),
                link.getCurrentUses(),
                link.getStatus(),
                link.getExpiresAt(),
                link.getCreatedAt(),
                link.getUpdatedAt()
        );
    }
}
