package dev.ledgerpulse.webhook.api;

import dev.ledgerpulse.webhook.domain.WebhookDeliveryStatus;
import dev.ledgerpulse.webhook.domain.WebhookEndpointStatus;
import dev.ledgerpulse.webhook.service.WebhookManagementService;
import dev.ledgerpulse.webhook.web.CorrelationIdFilter;
import dev.ledgerpulse.webhook.web.PageResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@RestController
@RequestMapping("/api/v1/webhooks")
@Validated
public class WebhookManagementController {

    private final WebhookManagementService managementService;

    public WebhookManagementController(WebhookManagementService managementService) {
        this.managementService = managementService;
    }

    @PostMapping("/endpoints")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<WebhookEndpointResponse> createEndpoint(
            @Valid @RequestBody CreateWebhookEndpointRequest request
    ) {
        WebhookEndpointResponse created = managementService.createEndpoint(request);
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @GetMapping("/endpoints")
    public ResponseEntity<PageResponse<WebhookEndpointResponse>> listEndpoints(
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size,
            @RequestParam(required = false) UUID merchantId,
            @RequestParam(required = false) WebhookEndpointStatus status
    ) {
        return ResponseEntity.ok(managementService.listEndpoints(merchantId, status, page, size));
    }

    @PatchMapping("/endpoints/{endpointId}/status")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<WebhookEndpointResponse> updateEndpointStatus(
            @PathVariable UUID endpointId,
            @Valid @RequestBody UpdateWebhookEndpointStatusRequest request
    ) {
        return ResponseEntity.ok(managementService.updateEndpointStatus(endpointId, request));
    }

    @PutMapping("/endpoints/{endpointId}/subscriptions")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<WebhookEndpointResponse> updateEndpointSubscriptions(
            @PathVariable UUID endpointId,
            @Valid @RequestBody UpdateWebhookSubscriptionsRequest request
    ) {
        return ResponseEntity.ok(managementService.updateEndpointSubscriptions(endpointId, request));
    }

    @PostMapping("/endpoints/{endpointId}/rotate-secret")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<RotateWebhookSecretResponse> rotateEndpointSecret(@PathVariable UUID endpointId) {
        return ResponseEntity.ok(managementService.rotateEndpointSecret(endpointId));
    }

    @PostMapping("/endpoints/{endpointId}/test-ping")
    @PreAuthorize("hasAnyRole('ADMIN', 'ANALYST')")
    public ResponseEntity<WebhookTestPingResponse> testPingEndpoint(
            @PathVariable UUID endpointId,
            HttpServletRequest httpRequest
    ) {
        String correlationId = CorrelationIdFilter.resolveCorrelationId(httpRequest);
        return ResponseEntity.ok(managementService.testPingEndpoint(endpointId, correlationId));
    }

    @GetMapping("/endpoints/{endpointId}/stats")
    public ResponseEntity<WebhookEndpointStatsResponse> getEndpointStats(@PathVariable UUID endpointId) {
        return ResponseEntity.ok(managementService.getEndpointStats(endpointId));
    }

    @GetMapping("/summary")
    public ResponseEntity<WebhookSummaryResponse> getSummary() {
        return ResponseEntity.ok(managementService.getSummary());
    }

    @GetMapping("/deliveries")
    public ResponseEntity<PageResponse<WebhookDeliveryResponse>> listDeliveries(
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size,
            @RequestParam(required = false) WebhookDeliveryStatus status,
            @RequestParam(required = false) UUID merchantId,
            @RequestParam(required = false) String eventType,
            @RequestParam(required = false) UUID eventId
    ) {
        return ResponseEntity.ok(managementService.listDeliveries(status, merchantId, eventType, eventId, page, size));
    }

    @GetMapping("/deliveries/export.csv")
    public ResponseEntity<String> exportDeliveriesCsv(
            @RequestParam(required = false) WebhookDeliveryStatus status,
            @RequestParam(required = false) UUID merchantId,
            @RequestParam(required = false) @Size(max = 80) String eventType
    ) {
        String csv = managementService.exportDeliveriesCsv(status, merchantId, eventType);
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType("text/csv; charset=UTF-8"))
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"ledgerpulse-webhook-deliveries.csv\"")
                .body(csv);
    }

    @GetMapping("/deliveries/{deliveryId}")
    public ResponseEntity<WebhookDeliveryResponse> getDeliveryById(@PathVariable UUID deliveryId) {
        return ResponseEntity.ok(managementService.getDeliveryById(deliveryId));
    }

    @PostMapping("/dlq/{deliveryId}/replay")
    @PreAuthorize("hasAnyRole('ADMIN', 'ANALYST')")
    public ResponseEntity<DlqReplayResponse> replayDlqDelivery(@PathVariable UUID deliveryId) {
        return ResponseEntity.ok(managementService.replayDlqDelivery(deliveryId));
    }

    @PostMapping("/dlq/replay-batch")
    @PreAuthorize("hasAnyRole('ADMIN', 'ANALYST')")
    public ResponseEntity<BatchDlqReplayResponse> replayDlqBatch(
            @Valid @RequestBody(required = false) BatchDlqReplayRequest request
    ) {
        return ResponseEntity.ok(managementService.replayDlqBatch(request));
    }
}
