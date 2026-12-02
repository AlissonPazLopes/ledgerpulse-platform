package dev.ledgerpulse.webhook.observability;

import dev.ledgerpulse.webhook.domain.WebhookDeliveryStatus;
import dev.ledgerpulse.webhook.domain.WebhookEndpointStatus;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import org.springframework.stereotype.Component;

@Component
public class WebhookDispatcherMetrics {

    private final MeterRegistry meterRegistry;
    private final Timer webhookDeliveryTimer;

    public WebhookDispatcherMetrics(MeterRegistry meterRegistry) {
        this.meterRegistry = meterRegistry;
        this.webhookDeliveryTimer = Timer.builder("webhook_delivery_latency")
                .description("Latency of outbound HMAC webhook HTTP delivery calls")
                .publishPercentileHistogram(true)
                .register(meterRegistry);
    }

    public Timer.Sample startDeliveryTimer() {
        return Timer.start(meterRegistry);
    }

    public void stopDeliveryTimer(Timer.Sample sample) {
        if (sample != null) {
            sample.stop(webhookDeliveryTimer);
        }
    }

    public void recordDeliveryOutcome(WebhookDeliveryStatus status, String eventType) {
        String statusTag = status != null ? status.name() : "UNKNOWN";
        String eventTypeTag = (eventType != null && !eventType.isBlank()) ? eventType : "unknown";

        Counter.builder("webhook_deliveries_total")
                .description("Total webhook delivery attempts by resulting status and eventType")
                .tag("status", statusTag)
                .tag("eventType", eventTypeTag)
                .register(meterRegistry)
                .increment();

        if (status == WebhookDeliveryStatus.DLQ) {
            Counter.builder("webhook_dlq_total")
                    .description("Total webhook deliveries routed to DLQ after retry exhaustion or irreversible error")
                    .tag("eventType", eventTypeTag)
                    .register(meterRegistry)
                    .increment();
        }
    }

    public void recordDlqReplay(WebhookDeliveryStatus status) {
        String statusTag = status != null ? status.name() : "UNKNOWN";
        Counter.builder("webhook_dlq_replays_total")
                .description("Total manual DLQ webhook replays by outcome status")
                .tag("status", statusTag)
                .register(meterRegistry)
                .increment();
    }

    public void recordSecretRotation() {
        Counter.builder("webhook_secret_rotations_total")
                .description("Total administrative HMAC secret rotations")
                .register(meterRegistry)
                .increment();
    }

    public void recordEndpointStatusChange(WebhookEndpointStatus status) {
        String statusTag = status != null ? status.name() : "UNKNOWN";
        Counter.builder("webhook_endpoint_status_changes_total")
                .description("Total webhook endpoint lifecycle status changes")
                .tag("status", statusTag)
                .register(meterRegistry)
                .increment();
    }

    public void recordTestPing(boolean delivered) {
        String outcome = delivered ? "success" : "failure";
        Counter.builder("webhook_test_pings_total")
                .description("Total synthetic HMAC webhook test-ping attempts by outcome")
                .tag("outcome", outcome)
                .register(meterRegistry)
                .increment();
    }

    public void recordSubscriptionFiltered(String eventType) {
        String eventTypeTag = (eventType != null && !eventType.isBlank()) ? eventType.trim() : "unknown";
        Counter.builder("webhook_subscription_filtered_total")
                .description("Total webhook deliveries suppressed because endpoint subscribedEvents filter excludes eventType")
                .tag("eventType", eventTypeTag)
                .register(meterRegistry)
                .increment();
    }
}
