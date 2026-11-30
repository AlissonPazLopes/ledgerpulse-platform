package dev.ledgerpulse.webhook.repository;

import dev.ledgerpulse.webhook.domain.WebhookDelivery;
import dev.ledgerpulse.webhook.domain.WebhookDeliveryStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;

import java.util.Optional;
import java.util.UUID;

public interface WebhookDeliveryRepository extends JpaRepository<WebhookDelivery, UUID>, JpaSpecificationExecutor<WebhookDelivery> {

    Optional<WebhookDelivery> findByEventIdAndEndpointId(UUID eventId, UUID endpointId);

    long countByStatus(WebhookDeliveryStatus status);

    @Query("SELECT AVG(d.lastLatencyMs) FROM WebhookDelivery d WHERE d.lastLatencyMs IS NOT NULL")
    Double findAverageLatencyMs();
}
