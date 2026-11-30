package dev.ledgerpulse.webhook.service;

import dev.ledgerpulse.webhook.api.BatchDlqReplayRequest;
import dev.ledgerpulse.webhook.api.BatchDlqReplayResponse;
import dev.ledgerpulse.webhook.api.CreateWebhookEndpointRequest;
import dev.ledgerpulse.webhook.api.DlqReplayResponse;
import dev.ledgerpulse.webhook.api.RotateWebhookSecretResponse;
import dev.ledgerpulse.webhook.api.UpdateWebhookEndpointStatusRequest;
import dev.ledgerpulse.webhook.api.WebhookDeliveryAttemptResponse;
import dev.ledgerpulse.webhook.api.WebhookDeliveryResponse;
import dev.ledgerpulse.webhook.api.WebhookEndpointResponse;
import dev.ledgerpulse.webhook.api.WebhookSummaryResponse;
import dev.ledgerpulse.webhook.api.WebhookTestPingResponse;
import dev.ledgerpulse.webhook.domain.WebhookDelivery;
import dev.ledgerpulse.webhook.domain.WebhookDeliveryAttempt;
import dev.ledgerpulse.webhook.domain.WebhookDeliveryStatus;
import dev.ledgerpulse.webhook.domain.WebhookEndpoint;
import dev.ledgerpulse.webhook.domain.WebhookEndpointStatus;
import dev.ledgerpulse.webhook.observability.WebhookDispatcherMetrics;
import dev.ledgerpulse.webhook.repository.WebhookDeliveryAttemptRepository;
import dev.ledgerpulse.webhook.repository.WebhookDeliveryRepository;
import dev.ledgerpulse.webhook.repository.WebhookEndpointRepository;
import dev.ledgerpulse.webhook.web.DomainValidationException;
import dev.ledgerpulse.webhook.web.PageResponse;
import dev.ledgerpulse.webhook.web.ResourceNotFoundException;
import dev.ledgerpulse.webhook.web.ValidationFieldError;
import jakarta.persistence.criteria.Predicate;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.net.URI;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
public class WebhookManagementService {

    private static final Logger log = LoggerFactory.getLogger(WebhookManagementService.class);
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static final HexFormat HEX_FORMAT = HexFormat.of();

    private final WebhookEndpointRepository endpointRepository;
    private final WebhookDeliveryRepository deliveryRepository;
    private final WebhookDeliveryAttemptRepository attemptRepository;
    private final WebhookDeliveryEngine deliveryEngine;
    private final WebhookDispatcherMetrics metrics;

    public WebhookManagementService(
            WebhookEndpointRepository endpointRepository,
            WebhookDeliveryRepository deliveryRepository,
            WebhookDeliveryAttemptRepository attemptRepository,
            WebhookDeliveryEngine deliveryEngine,
            WebhookDispatcherMetrics metrics
    ) {
        this.endpointRepository = endpointRepository;
        this.deliveryRepository = deliveryRepository;
        this.attemptRepository = attemptRepository;
        this.deliveryEngine = deliveryEngine;
        this.metrics = metrics;
    }

    @Transactional
    public WebhookEndpointResponse createEndpoint(CreateWebhookEndpointRequest request) {
        String normalizedUrl = validateHttpUri(request.targetUrl());
        String description = StringUtils.hasText(request.description()) ? request.description().trim() : null;

        WebhookEndpoint endpoint = new WebhookEndpoint(
                UUID.randomUUID(),
                request.merchantId(),
                normalizedUrl,
                request.secret().trim(),
                description,
                WebhookEndpointStatus.ACTIVE
        );
        WebhookEndpoint saved = endpointRepository.saveAndFlush(endpoint);
        return toEndpointResponse(saved);
    }

    @Transactional
    public WebhookEndpointResponse updateEndpointStatus(
            UUID endpointId,
            UpdateWebhookEndpointStatusRequest request
    ) {
        WebhookEndpoint endpoint = endpointRepository.findById(endpointId)
                .orElseThrow(() -> new ResourceNotFoundException("Endpoint webhook não encontrado: " + endpointId));

        endpoint.updateStatus(request.status());
        WebhookEndpoint saved = endpointRepository.saveAndFlush(endpoint);
        metrics.recordEndpointStatusChange(saved.getStatus());
        return toEndpointResponse(saved);
    }

    @Transactional
    public RotateWebhookSecretResponse rotateEndpointSecret(UUID endpointId) {
        WebhookEndpoint endpoint = endpointRepository.findById(endpointId)
                .orElseThrow(() -> new ResourceNotFoundException("Endpoint webhook não encontrado: " + endpointId));

        byte[] randomBytes = new byte[32];
        SECURE_RANDOM.nextBytes(randomBytes);
        String newSigningSecret = "whsec_" + HEX_FORMAT.formatHex(randomBytes);

        endpoint.rotateSigningSecret(newSigningSecret);
        WebhookEndpoint saved = endpointRepository.saveAndFlush(endpoint);
        metrics.recordSecretRotation();

        Instant rotatedAt = saved.getUpdatedAt() != null ? saved.getUpdatedAt() : Instant.now();
        return new RotateWebhookSecretResponse(
                saved.getId(),
                saved.getMerchantId(),
                newSigningSecret,
                saved.getMaskedSecretPreview(),
                rotatedAt
        );
    }

    public WebhookTestPingResponse testPingEndpoint(UUID endpointId, String correlationId) {
        WebhookEndpoint endpoint = endpointRepository.findById(endpointId)
                .orElseThrow(() -> new ResourceNotFoundException("Endpoint webhook não encontrado: " + endpointId));

        WebhookTestPingResponse pingResult = deliveryEngine.executeTestPing(endpoint, correlationId);
        metrics.recordTestPing(pingResult.delivered());
        return pingResult;
    }

    @Transactional(readOnly = true)
    public WebhookSummaryResponse getSummary() {
        long totalEndpoints = endpointRepository.count();
        long activeEndpoints = endpointRepository.countByStatus(WebhookEndpointStatus.ACTIVE);
        long pausedEndpoints = endpointRepository.countByStatus(WebhookEndpointStatus.PAUSED);

        long totalDeliveries = deliveryRepository.count();
        long deliveredCount = deliveryRepository.countByStatus(WebhookDeliveryStatus.DELIVERED);
        long pendingCount = deliveryRepository.countByStatus(WebhookDeliveryStatus.PENDING);
        long retryingCount = deliveryRepository.countByStatus(WebhookDeliveryStatus.RETRYING);
        long dlqCount = deliveryRepository.countByStatus(WebhookDeliveryStatus.DLQ);

        Double avg = deliveryRepository.findAverageLatencyMs();
        double averageLatencyMs = avg != null ? Math.round(avg * 100.0) / 100.0 : 0.0;

        return new WebhookSummaryResponse(
                totalEndpoints,
                activeEndpoints,
                pausedEndpoints,
                totalDeliveries,
                deliveredCount,
                pendingCount,
                retryingCount,
                dlqCount,
                averageLatencyMs
        );
    }

    @Transactional(readOnly = true)
    public PageResponse<WebhookEndpointResponse> listEndpoints(
            UUID merchantId,
            WebhookEndpointStatus status,
            int page,
            int size
    ) {
        Pageable pageable = PageRequest.of(page, size, Sort.by(Sort.Direction.DESC, "createdAt"));
        Specification<WebhookEndpoint> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (merchantId != null) {
                predicates.add(cb.equal(root.get("merchantId"), merchantId));
            }
            if (status != null) {
                predicates.add(cb.equal(root.get("status"), status));
            }
            return cb.and(predicates.toArray(Predicate[]::new));
        };

        Page<WebhookEndpointResponse> result = endpointRepository.findAll(spec, pageable)
                .map(this::toEndpointResponse);
        return PageResponse.from(result);
    }

    @Transactional(readOnly = true)
    public PageResponse<WebhookDeliveryResponse> listDeliveries(
            WebhookDeliveryStatus status,
            UUID merchantId,
            String eventType,
            UUID eventId,
            int page,
            int size
    ) {
        Pageable pageable = PageRequest.of(page, size, Sort.by(Sort.Direction.DESC, "createdAt"));
        Specification<WebhookDelivery> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (status != null) {
                predicates.add(cb.equal(root.get("status"), status));
            }
            if (merchantId != null) {
                predicates.add(cb.equal(root.get("merchantId"), merchantId));
            }
            if (StringUtils.hasText(eventType)) {
                predicates.add(cb.equal(root.get("eventType"), eventType.trim()));
            }
            if (eventId != null) {
                predicates.add(cb.equal(root.get("eventId"), eventId));
            }
            return cb.and(predicates.toArray(Predicate[]::new));
        };

        Page<WebhookDelivery> deliveryPage = deliveryRepository.findAll(spec, pageable);
        List<WebhookDelivery> deliveries = deliveryPage.getContent();
        if (deliveries.isEmpty()) {
            return PageResponse.from(deliveryPage.map(d -> toDeliveryResponse(d, "", List.of())));
        }

        List<UUID> deliveryIds = deliveries.stream().map(WebhookDelivery::getId).toList();
        Map<UUID, List<WebhookDeliveryAttemptResponse>> attemptsByDelivery = attemptRepository
                .findByDeliveryIdInOrderByAttemptNumberAsc(deliveryIds)
                .stream()
                .collect(Collectors.groupingBy(
                        WebhookDeliveryAttempt::getDeliveryId,
                        Collectors.mapping(this::toAttemptResponse, Collectors.toList())
                ));

        Set<UUID> endpointIds = deliveries.stream().map(WebhookDelivery::getEndpointId).collect(Collectors.toSet());
        Map<UUID, String> targetUrlsByEndpointId = endpointRepository.findAllById(endpointIds).stream()
                .collect(Collectors.toMap(WebhookEndpoint::getId, WebhookEndpoint::getTargetUrl));

        Page<WebhookDeliveryResponse> mapped = deliveryPage.map(delivery -> toDeliveryResponse(
                delivery,
                targetUrlsByEndpointId.getOrDefault(delivery.getEndpointId(), ""),
                attemptsByDelivery.getOrDefault(delivery.getId(), List.of())
        ));
        return PageResponse.from(mapped);
    }

    public DlqReplayResponse replayDlqDelivery(UUID deliveryId) {
        WebhookDeliveryEngine.DlqReplayResult result = deliveryEngine.replayDlqDelivery(deliveryId);
        metrics.recordDlqReplay(result.status());
        return new DlqReplayResponse(
                result.deliveryId(),
                result.eventId(),
                result.status(),
                result.replayedAt(),
                result.httpStatus(),
                result.latencyMs(),
                result.errorMessage()
        );
    }

    public BatchDlqReplayResponse replayDlqBatch(BatchDlqReplayRequest request) {
        BatchDlqReplayRequest effective = request != null
                ? request
                : new BatchDlqReplayRequest(null, null, BatchDlqReplayRequest.DEFAULT_LIMIT);
        int requestedLimit = effective.resolveLimit();
        UUID merchantId = effective.merchantId();
        String normalizedEventType = StringUtils.hasText(effective.eventType())
                ? effective.eventType().trim()
                : null;

        Pageable pageable = PageRequest.of(
                0,
                requestedLimit,
                Sort.by(Sort.Direction.ASC, "createdAt").and(Sort.by("id"))
        );
        Specification<WebhookDelivery> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(cb.equal(root.get("status"), WebhookDeliveryStatus.DLQ));
            if (merchantId != null) {
                predicates.add(cb.equal(root.get("merchantId"), merchantId));
            }
            if (normalizedEventType != null) {
                predicates.add(cb.equal(root.get("eventType"), normalizedEventType));
            }
            return cb.and(predicates.toArray(Predicate[]::new));
        };

        List<WebhookDelivery> candidates = deliveryRepository.findAll(spec, pageable).getContent();
        List<DlqReplayResponse> results = new ArrayList<>(candidates.size());
        int deliveredCount = 0;
        int failedCount = 0;

        for (WebhookDelivery candidate : candidates) {
            try {
                DlqReplayResponse replayed = replayDlqDelivery(candidate.getId());
                results.add(replayed);
                if (replayed.status() == WebhookDeliveryStatus.DELIVERED) {
                    deliveredCount++;
                } else {
                    failedCount++;
                }
            } catch (RuntimeException ex) {
                log.warn("Falha no replay em lote da entrega DLQ {}: {}", candidate.getId(), ex.getMessage());
                failedCount++;
                metrics.recordDlqReplay(candidate.getStatus());
                results.add(new DlqReplayResponse(
                        candidate.getId(),
                        candidate.getEventId(),
                        candidate.getStatus(),
                        Instant.now(),
                        null,
                        0L,
                        ex.getMessage()
                ));
            }
        }

        return new BatchDlqReplayResponse(
                requestedLimit,
                results.size(),
                deliveredCount,
                failedCount,
                results
        );
    }

    private String validateHttpUri(String rawUrl) {
        String candidate = rawUrl == null ? "" : rawUrl.trim();
        try {
            URI uri = URI.create(candidate);
            String scheme = uri.getScheme();
            if (scheme == null || (!scheme.equalsIgnoreCase("http") && !scheme.equalsIgnoreCase("https"))
                    || !StringUtils.hasText(uri.getHost())) {
                throw new DomainValidationException(
                        "targetUrl deve usar esquema http:// ou https:// com host válido.",
                        List.of(new ValidationFieldError("targetUrl", "must be a valid http or https URL"))
                );
            }
            return uri.toString();
        } catch (IllegalArgumentException ex) {
            throw new DomainValidationException(
                    "targetUrl inválida.",
                    List.of(new ValidationFieldError("targetUrl", "must be a valid URI"))
            );
        }
    }

    private WebhookEndpointResponse toEndpointResponse(WebhookEndpoint endpoint) {
        return new WebhookEndpointResponse(
                endpoint.getId(),
                endpoint.getMerchantId(),
                endpoint.getTargetUrl(),
                endpoint.getMaskedSecretPreview(),
                endpoint.getDescription(),
                endpoint.getStatus(),
                endpoint.getCreatedAt(),
                endpoint.getUpdatedAt()
        );
    }

    private WebhookDeliveryAttemptResponse toAttemptResponse(WebhookDeliveryAttempt attempt) {
        return new WebhookDeliveryAttemptResponse(
                attempt.getAttemptNumber(),
                attempt.getHttpStatus(),
                attempt.getLatencyMs(),
                attempt.getSignatureHeader(),
                attempt.getErrorMessage(),
                attempt.getAttemptedAt()
        );
    }

    private WebhookDeliveryResponse toDeliveryResponse(
            WebhookDelivery delivery,
            String targetUrl,
            List<WebhookDeliveryAttemptResponse> attempts
    ) {
        return new WebhookDeliveryResponse(
                delivery.getId(),
                delivery.getEventId(),
                delivery.getEventType(),
                delivery.getMerchantId(),
                delivery.getEndpointId(),
                targetUrl,
                delivery.getCorrelationId(),
                delivery.getStatus(),
                delivery.getAttemptCount(),
                delivery.getMaxAttempts(),
                delivery.getLastHttpStatus(),
                delivery.getLastLatencyMs(),
                delivery.getLastError(),
                delivery.getSignatureHeader(),
                delivery.getCreatedAt(),
                delivery.getUpdatedAt(),
                delivery.getDeliveredAt(),
                attempts
        );
    }
}
