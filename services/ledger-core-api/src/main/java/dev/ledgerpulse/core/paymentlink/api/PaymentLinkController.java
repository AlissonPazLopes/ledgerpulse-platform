package dev.ledgerpulse.core.paymentlink.api;

import dev.ledgerpulse.core.idempotency.IdempotencyService;
import dev.ledgerpulse.core.payment.api.PaymentResponse;
import dev.ledgerpulse.core.paymentlink.domain.PaymentLinkStatus;
import dev.ledgerpulse.core.paymentlink.service.PaymentLinkService;
import dev.ledgerpulse.core.web.CorrelationIdFilter;
import dev.ledgerpulse.core.web.PageResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@Validated
@RestController
@RequestMapping("/api/v1/payment-links")
public class PaymentLinkController {

    private final PaymentLinkService paymentLinkService;

    public PaymentLinkController(PaymentLinkService paymentLinkService) {
        this.paymentLinkService = paymentLinkService;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAnyRole('ADMIN', 'ANALYST', 'MERCHANT')")
    public PaymentLinkResponse createPaymentLink(
            @Valid @RequestBody CreatePaymentLinkRequest request,
            Authentication authentication,
            HttpServletRequest httpRequest
    ) {
        return paymentLinkService.createPaymentLink(
                request,
                authentication,
                CorrelationIdFilter.resolveCorrelationId(httpRequest)
        );
    }

    @GetMapping
    @PreAuthorize("hasAnyRole('ADMIN', 'ANALYST', 'VIEWER', 'MERCHANT')")
    public PageResponse<PaymentLinkResponse> listPaymentLinks(
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size,
            @RequestParam(required = false) PaymentLinkStatus status,
            @RequestParam(required = false) UUID merchantId,
            Authentication authentication
    ) {
        return paymentLinkService.listPaymentLinks(status, merchantId, page, size, authentication);
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAnyRole('ADMIN', 'ANALYST', 'VIEWER', 'MERCHANT')")
    public PaymentLinkResponse getPaymentLinkById(
            @PathVariable UUID id,
            Authentication authentication
    ) {
        return paymentLinkService.getPaymentLinkById(id, authentication);
    }

    @GetMapping("/code/{code}")
    @PreAuthorize("hasAnyRole('ADMIN', 'ANALYST', 'VIEWER', 'MERCHANT')")
    public PaymentLinkResponse getPaymentLinkByCode(
            @PathVariable @NotBlank @Size(max = 32) String code,
            Authentication authentication
    ) {
        return paymentLinkService.getPaymentLinkByCode(code, authentication);
    }

    @PatchMapping("/{id}/deactivate")
    @PreAuthorize("hasAnyRole('ADMIN', 'ANALYST', 'MERCHANT')")
    public PaymentLinkResponse deactivatePaymentLink(
            @PathVariable UUID id,
            Authentication authentication,
            HttpServletRequest httpRequest
    ) {
        return paymentLinkService.deactivatePaymentLink(
                id,
                authentication,
                CorrelationIdFilter.resolveCorrelationId(httpRequest)
        );
    }

    @PostMapping("/{code}/checkout")
    @PreAuthorize("hasAnyRole('ADMIN', 'ANALYST', 'MERCHANT')")
    public ResponseEntity<PaymentResponse> checkout(
            @PathVariable @NotBlank @Size(max = 32) String code,
            @RequestHeader("Idempotency-Key") String idempotencyKey,
            @Valid @RequestBody PaymentLinkCheckoutRequest request,
            HttpServletRequest httpRequest,
            Authentication authentication
    ) {
        String correlationId = CorrelationIdFilter.resolveCorrelationId(httpRequest);
        IdempotencyService.IdempotencyExecution<PaymentResponse> execution = paymentLinkService.checkout(
                code,
                request,
                idempotencyKey,
                correlationId,
                authentication
        );

        ResponseEntity.BodyBuilder builder = ResponseEntity.status(HttpStatus.CREATED);
        if (execution.replayed()) {
            builder.header("X-Idempotent-Replay", "true");
        }
        return builder.body(execution.body());
    }
}
