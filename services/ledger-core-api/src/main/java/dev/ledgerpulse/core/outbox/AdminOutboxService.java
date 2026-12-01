package dev.ledgerpulse.core.outbox;

import dev.ledgerpulse.core.audit.service.OperatorAuditService;
import dev.ledgerpulse.core.observability.LedgerCoreMetrics;
import dev.ledgerpulse.core.web.InvalidPaymentStateException;
import dev.ledgerpulse.core.web.PageResponse;
import dev.ledgerpulse.core.web.ResourceNotFoundException;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
public class AdminOutboxService {

    private final OutboxEventRepository outboxEventRepository;
    private final OperatorAuditService operatorAuditService;
    private final LedgerCoreMetrics metrics;

    public AdminOutboxService(
            OutboxEventRepository outboxEventRepository,
            OperatorAuditService operatorAuditService,
            LedgerCoreMetrics metrics
    ) {
        this.outboxEventRepository = outboxEventRepository;
        this.operatorAuditService = operatorAuditService;
        this.metrics = metrics;
    }

    @Transactional(readOnly = true)
    public OutboxSummaryResponse getSummary() {
        long totalEvents = outboxEventRepository.count();
        long pendingCount = outboxEventRepository.countByStatus(OutboxStatus.PENDING);
        long publishedCount = outboxEventRepository.countByStatus(OutboxStatus.PUBLISHED);
        long failedCount = outboxEventRepository.countByStatus(OutboxStatus.FAILED);
        return new OutboxSummaryResponse(totalEvents, pendingCount, publishedCount, failedCount);
    }

    @Transactional(readOnly = true)
    public PageResponse<OutboxEventResponse> listEvents(
            OutboxStatus status,
            String eventType,
            String aggregateType,
            int page,
            int size
    ) {
        Specification<OutboxEvent> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (status != null) {
                predicates.add(cb.equal(root.get("status"), status));
            }
            if (StringUtils.hasText(eventType)) {
                predicates.add(cb.equal(root.get("eventType"), eventType.trim()));
            }
            if (StringUtils.hasText(aggregateType)) {
                predicates.add(cb.equal(root.get("aggregateType"), aggregateType.trim()));
            }
            return cb.and(predicates.toArray(Predicate[]::new));
        };

        var pageable = PageRequest.of(page, size, Sort.by(Sort.Direction.DESC, "createdAt").and(Sort.by("id")));
        return PageResponse.from(outboxEventRepository.findAll(spec, pageable), OutboxEventResponse::from);
    }

    @Transactional
    public OutboxEventResponse requeueEvent(UUID eventId, String correlationId) {
        OutboxEvent event = outboxEventRepository.findById(eventId)
                .orElseThrow(() -> new ResourceNotFoundException("Evento Outbox não encontrado: " + eventId));

        if (event.getStatus() != OutboxStatus.FAILED) {
            throw new InvalidPaymentStateException(
                    "Evento Outbox " + eventId + " não está em estado FAILED (estado atual: " + event.getStatus() + ")."
            );
        }

        int previousAttempts = event.getAttempts();
        String previousError = event.getLastError();
        event.requeueForRetry();
        OutboxEvent saved = outboxEventRepository.saveAndFlush(event);

        Map<String, Object> details = new LinkedHashMap<>();
        details.put("eventType", saved.getEventType());
        details.put("aggregateType", saved.getAggregateType());
        details.put("previousAttempts", previousAttempts);
        if (previousError != null) {
            details.put("previousError", previousError);
        }
        operatorAuditService.recordAction(
                "OUTBOX_EVENT_REQUEUED",
                "OUTBOX_EVENT",
                saved.getId(),
                details,
                correlationId
        );
        metrics.recordOutboxRequeue("single", 1);

        return OutboxEventResponse.from(saved);
    }

    @Transactional
    public OutboxBatchRequeueResponse requeueFailedBatch(String correlationId) {
        List<OutboxEvent> failedEvents = outboxEventRepository.findTop100ByStatusOrderByCreatedAtAsc(OutboxStatus.FAILED);
        List<UUID> requeuedIds = new ArrayList<>(failedEvents.size());
        for (OutboxEvent event : failedEvents) {
            event.requeueForRetry();
            requeuedIds.add(event.getId());
        }
        if (!failedEvents.isEmpty()) {
            outboxEventRepository.saveAllAndFlush(failedEvents);
        }

        Map<String, Object> details = new LinkedHashMap<>();
        details.put("requeuedCount", requeuedIds.size());
        details.put("eventIds", requeuedIds);
        operatorAuditService.recordAction(
                "OUTBOX_FAILED_REQUEUED",
                "OUTBOX_EVENT",
                null,
                details,
                correlationId
        );
        metrics.recordOutboxRequeue("batch", requeuedIds.size());

        return new OutboxBatchRequeueResponse(requeuedIds.size(), requeuedIds);
    }
}
