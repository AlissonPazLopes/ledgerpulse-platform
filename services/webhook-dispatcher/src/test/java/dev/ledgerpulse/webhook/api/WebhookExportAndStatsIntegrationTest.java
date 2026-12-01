package dev.ledgerpulse.webhook.api;

import dev.ledgerpulse.webhook.domain.WebhookDelivery;
import dev.ledgerpulse.webhook.domain.WebhookDeliveryStatus;
import dev.ledgerpulse.webhook.domain.WebhookEndpoint;
import dev.ledgerpulse.webhook.domain.WebhookEndpointStatus;
import dev.ledgerpulse.webhook.repository.WebhookDeliveryRepository;
import dev.ledgerpulse.webhook.repository.WebhookEndpointRepository;
import dev.ledgerpulse.webhook.security.AuthenticatedOperator;
import dev.ledgerpulse.webhook.security.JwtService;
import dev.ledgerpulse.webhook.security.UserRole;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.startsWith;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:h2:mem:ledgerpulse_webhooks_export_stats_test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1;INIT=CREATE SCHEMA IF NOT EXISTS webhooks"
})
class WebhookExportAndStatsIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JwtService jwtService;

    @Autowired
    private WebhookEndpointRepository endpointRepository;

    @Autowired
    private WebhookDeliveryRepository deliveryRepository;

    private String viewerToken;

    @BeforeEach
    void setUp() {
        viewerToken = jwtService.generateToken(new AuthenticatedOperator(
                UUID.randomUUID(),
                "Export Viewer",
                "export.viewer@ledgerpulse.dev",
                UserRole.VIEWER
        ));
    }

    @Test
    void shouldReturnEndpointStatsAndExportFilteredDeliveriesCsv() throws Exception {
        UUID merchantId = UUID.randomUUID();
        WebhookEndpoint emptyEndpoint = endpointRepository.saveAndFlush(new WebhookEndpoint(
                UUID.randomUUID(),
                merchantId,
                "http://localhost:8082/api/v1/sink/empty",
                "whsec_empty_endpoint_secret_2026",
                "Empty Endpoint",
                WebhookEndpointStatus.PAUSED
        ));

        WebhookEndpoint activeEndpoint = endpointRepository.saveAndFlush(new WebhookEndpoint(
                UUID.randomUUID(),
                merchantId,
                "http://localhost:8082/api/v1/sink/active",
                "whsec_active_endpoint_secret_2026",
                "Active Endpoint",
                WebhookEndpointStatus.ACTIVE
        ));

        // 1. Auth & 404 & 0-delivery stats endpoint
        mockMvc.perform(get("/api/v1/webhooks/endpoints/{endpointId}/stats", activeEndpoint.getId()))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(get("/api/v1/webhooks/deliveries/export.csv"))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(get("/api/v1/webhooks/endpoints/{endpointId}/stats", UUID.randomUUID())
                        .header("Authorization", "Bearer " + viewerToken))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/resource-not-found"));

        mockMvc.perform(get("/api/v1/webhooks/endpoints/{endpointId}/stats", emptyEndpoint.getId())
                        .header("Authorization", "Bearer " + viewerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.endpointId").value(emptyEndpoint.getId().toString()))
                .andExpect(jsonPath("$.status").value("PAUSED"))
                .andExpect(jsonPath("$.totalDeliveries").value(0))
                .andExpect(jsonPath("$.successRatePercent").value(0.0))
                .andExpect(jsonPath("$.averageLatencyMs").value(0.0))
                .andExpect(jsonPath("$.lastDeliveredAt").isEmpty());

        // 2. Seed deliveries for activeEndpoint: 2 DELIVERED (10ms, 20ms), 1 DLQ (30ms), 1 RETRYING (40ms)
        Instant t1 = Instant.parse("2026-12-01T10:00:00Z");
        Instant t2 = Instant.parse("2026-12-01T11:30:00Z");

        WebhookDelivery d1 = new WebhookDelivery(
                UUID.randomUUID(),
                UUID.randomUUID(),
                activeEndpoint.getId(),
                merchantId,
                "payment.settled",
                "corr-1, \"quoted\"",
                "{}",
                4
        );
        d1.recordAttemptOutcome(1, 200, 10L, "t=1,v1=aa", null, false, false, t1);
        deliveryRepository.saveAndFlush(d1);

        WebhookDelivery d2 = new WebhookDelivery(
                UUID.randomUUID(),
                UUID.randomUUID(),
                activeEndpoint.getId(),
                merchantId,
                "payment.settled",
                "corr-2",
                "{}",
                4
        );
        d2.recordAttemptOutcome(1, 200, 20L, "t=2,v1=bb", null, false, false, t2);
        deliveryRepository.saveAndFlush(d2);

        WebhookDelivery d3 = new WebhookDelivery(
                UUID.randomUUID(),
                UUID.randomUUID(),
                activeEndpoint.getId(),
                merchantId,
                "dispute.opened",
                "corr-3",
                "{}",
                4
        );
        d3.recordAttemptOutcome(4, 500, 30L, "t=3,v1=cc", "HTTP 500", true, false, Instant.now());
        deliveryRepository.saveAndFlush(d3);

        WebhookDelivery d4 = new WebhookDelivery(
                UUID.randomUUID(),
                UUID.randomUUID(),
                activeEndpoint.getId(),
                merchantId,
                "payout.settled",
                "corr-4",
                "{}",
                4
        );
        d4.recordAttemptOutcome(1, 503, 40L, "t=4,v1=dd", "HTTP 503", true, false, Instant.now());
        deliveryRepository.saveAndFlush(d4);

        // 3. Stats check: 2 / 4 = 50.0%, avg (10+20+30+40)/4 = 25.0, lastDeliveredAt = 2026-12-01T11:30:00Z
        mockMvc.perform(get("/api/v1/webhooks/endpoints/{endpointId}/stats", activeEndpoint.getId())
                        .header("Authorization", "Bearer " + viewerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.endpointId").value(activeEndpoint.getId().toString()))
                .andExpect(jsonPath("$.merchantId").value(merchantId.toString()))
                .andExpect(jsonPath("$.status").value("ACTIVE"))
                .andExpect(jsonPath("$.totalDeliveries").value(4))
                .andExpect(jsonPath("$.deliveredCount").value(2))
                .andExpect(jsonPath("$.pendingCount").value(0))
                .andExpect(jsonPath("$.retryingCount").value(1))
                .andExpect(jsonPath("$.dlqCount").value(1))
                .andExpect(jsonPath("$.successRatePercent").value(50.0))
                .andExpect(jsonPath("$.averageLatencyMs").value(25.0))
                .andExpect(jsonPath("$.lastDeliveredAt").value("2026-12-01T11:30:00Z"));

        // 4. Filtered CSV export with RFC 4180 escaping
        MvcResult csvResult = mockMvc.perform(get("/api/v1/webhooks/deliveries/export.csv")
                        .header("Authorization", "Bearer " + viewerToken)
                        .param("merchantId", merchantId.toString())
                        .param("status", "DELIVERED")
                        .param("eventType", "payment.settled"))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Type", startsWith("text/csv")))
                .andExpect(header().string("Content-Disposition",
                        "attachment; filename=\"ledgerpulse-webhook-deliveries.csv\""))
                .andReturn();

        String csvBody = csvResult.getResponse().getContentAsString(StandardCharsets.UTF_8);
        String[] lines = csvBody.split("\n");
        assertThat(lines).hasSize(3);
        assertThat(lines[0]).isEqualTo(
                "deliveryId,eventId,eventType,merchantId,endpointId,status,attemptCount,maxAttempts,lastHttpStatus,lastLatencyMs,correlationId,createdAt,deliveredAt"
        );
        assertThat(csvBody).contains(d2.getId().toString(), "200", "20", "corr-2");
        assertThat(csvBody).contains(d1.getId().toString(), "\"corr-1, \"\"quoted\"\"\"");
    }
}
