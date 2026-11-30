package dev.ledgerpulse.core.dispute.api;

import dev.ledgerpulse.core.dispute.domain.DisputeReasonCode;
import dev.ledgerpulse.core.dispute.domain.DisputeStatus;
import dev.ledgerpulse.core.dispute.service.DisputeService;
import dev.ledgerpulse.core.idempotency.IdempotencyService;
import dev.ledgerpulse.core.web.CorrelationIdFilter;
import dev.ledgerpulse.core.web.PageResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@Validated
@RestController
@RequestMapping("/api/v1/disputes")
public class DisputeController {

    private final DisputeService disputeService;

    public DisputeController(DisputeService disputeService) {
        this.disputeService = disputeService;
    }

    @PostMapping
    @PreAuthorize("hasAnyRole('ADMIN', 'ANALYST', 'MERCHANT')")
    public ResponseEntity<DisputeResponse> createDispute(
            @RequestHeader("Idempotency-Key") String idempotencyKey,
            @Valid @RequestBody CreateDisputeRequest request,
            HttpServletRequest httpRequest,
            Authentication authentication
    ) {
        String correlationId = CorrelationIdFilter.resolveCorrelationId(httpRequest);
        IdempotencyService.IdempotencyExecution<DisputeResponse> execution =
                disputeService.createDispute(request, idempotencyKey, correlationId, authentication);

        ResponseEntity.BodyBuilder builder = ResponseEntity.status(HttpStatus.CREATED);
        if (execution.replayed()) {
            builder.header("X-Idempotent-Replay", "true");
        }
        return builder.body(execution.body());
    }

    @GetMapping
    @PreAuthorize("hasAnyRole('ADMIN', 'ANALYST', 'VIEWER', 'MERCHANT')")
    public PageResponse<DisputeResponse> listDisputes(
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size,
            @RequestParam(required = false) DisputeStatus status,
            @RequestParam(required = false) UUID paymentId,
            @RequestParam(required = false) DisputeReasonCode reasonCode,
            Authentication authentication
    ) {
        return disputeService.listDisputes(status, paymentId, reasonCode, page, size, authentication);
    }

    @GetMapping("/{disputeId}")
    @PreAuthorize("hasAnyRole('ADMIN', 'ANALYST', 'VIEWER', 'MERCHANT')")
    public DisputeResponse getDisputeById(
            @PathVariable UUID disputeId,
            Authentication authentication
    ) {
        return disputeService.getDisputeById(disputeId, authentication);
    }

    @PostMapping("/{disputeId}/resolve")
    @PreAuthorize("hasAnyRole('ADMIN', 'ANALYST')")
    public DisputeResponse resolveDispute(
            @PathVariable UUID disputeId,
            @Valid @RequestBody ResolveDisputeRequest request,
            HttpServletRequest httpRequest,
            Authentication authentication
    ) {
        String correlationId = CorrelationIdFilter.resolveCorrelationId(httpRequest);
        return disputeService.resolveDispute(disputeId, request, correlationId, authentication);
    }
}
