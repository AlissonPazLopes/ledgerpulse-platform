package dev.ledgerpulse.core.outbox;

import dev.ledgerpulse.core.web.CorrelationIdFilter;
import dev.ledgerpulse.core.web.PageResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@Validated
@RestController
@RequestMapping("/api/v1/admin/outbox")
public class AdminOutboxController {

    private final AdminOutboxService adminOutboxService;

    public AdminOutboxController(AdminOutboxService adminOutboxService) {
        this.adminOutboxService = adminOutboxService;
    }

    @GetMapping("/summary")
    @PreAuthorize("hasAnyRole('ADMIN', 'ANALYST')")
    public OutboxSummaryResponse getSummary() {
        return adminOutboxService.getSummary();
    }

    @GetMapping("/events")
    @PreAuthorize("hasAnyRole('ADMIN', 'ANALYST')")
    public PageResponse<OutboxEventResponse> listEvents(
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size,
            @RequestParam(required = false) OutboxStatus status,
            @RequestParam(required = false) @Size(max = 80) String eventType,
            @RequestParam(required = false) @Size(max = 40) String aggregateType
    ) {
        return adminOutboxService.listEvents(status, eventType, aggregateType, page, size);
    }

    @PostMapping("/events/{eventId}/requeue")
    @PreAuthorize("hasRole('ADMIN')")
    public OutboxEventResponse requeueEvent(
            @PathVariable UUID eventId,
            HttpServletRequest httpRequest
    ) {
        return adminOutboxService.requeueEvent(eventId, CorrelationIdFilter.resolveCorrelationId(httpRequest));
    }

    @PostMapping("/requeue-failed")
    @PreAuthorize("hasRole('ADMIN')")
    public OutboxBatchRequeueResponse requeueFailedBatch(HttpServletRequest httpRequest) {
        return adminOutboxService.requeueFailedBatch(CorrelationIdFilter.resolveCorrelationId(httpRequest));
    }
}
