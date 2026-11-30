package dev.ledgerpulse.core.transfer.api;

import dev.ledgerpulse.core.idempotency.IdempotencyService;
import dev.ledgerpulse.core.transfer.service.InternalTransferService;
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
@RequestMapping("/api/v1/transfers")
public class TransferController {

    private final InternalTransferService transferService;

    public TransferController(InternalTransferService transferService) {
        this.transferService = transferService;
    }

    @PostMapping
    @PreAuthorize("hasAnyRole('ADMIN', 'ANALYST')")
    public ResponseEntity<InternalTransferResponse> createTransfer(
            @RequestHeader("Idempotency-Key") String idempotencyKey,
            @Valid @RequestBody CreateInternalTransferRequest request,
            HttpServletRequest httpRequest,
            Authentication authentication
    ) {
        String correlationId = CorrelationIdFilter.resolveCorrelationId(httpRequest);
        IdempotencyService.IdempotencyExecution<InternalTransferResponse> execution =
                transferService.createTransfer(request, idempotencyKey, correlationId, authentication);

        ResponseEntity.BodyBuilder builder = ResponseEntity.status(HttpStatus.CREATED);
        if (execution.replayed()) {
            builder.header("X-Idempotent-Replay", "true");
        }
        return builder.body(execution.body());
    }

    @GetMapping
    @PreAuthorize("hasAnyRole('ADMIN', 'ANALYST', 'VIEWER')")
    public PageResponse<InternalTransferResponse> listTransfers(
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size,
            @RequestParam(required = false) UUID accountId
    ) {
        return transferService.listTransfers(accountId, page, size);
    }

    @GetMapping("/{transferId}")
    @PreAuthorize("hasAnyRole('ADMIN', 'ANALYST', 'VIEWER')")
    public InternalTransferResponse getTransferById(@PathVariable UUID transferId) {
        return transferService.getTransferById(transferId);
    }
}
