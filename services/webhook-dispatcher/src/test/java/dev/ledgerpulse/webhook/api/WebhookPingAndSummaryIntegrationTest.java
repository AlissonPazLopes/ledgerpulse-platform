package dev.ledgerpulse.webhook.api;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import dev.ledgerpulse.webhook.domain.WebhookDelivery;
import dev.ledgerpulse.webhook.domain.WebhookDeliveryStatus;
import dev.ledgerpulse.webhook.domain.WebhookEndpoint;
import dev.ledgerpulse.webhook.domain.WebhookEndpointStatus;
import dev.ledgerpulse.webhook.repository.WebhookDeliveryAttemptRepository;
import dev.ledgerpulse.webhook.repository.WebhookDeliveryRepository;
import dev.ledgerpulse.webhook.repository.WebhookEndpointRepository;
import dev.ledgerpulse.webhook.security.AuthenticatedOperator;
import dev.ledgerpulse.webhook.security.JwtService;
import dev.ledgerpulse.webhook.security.UserRole;
import dev.ledgerpulse.webhook.service.HmacSignatureService;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.MockWebServer;
import okhttp3.mockwebserver.RecordedRequest;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.actuate.observability.AutoConfigureObservability;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.io.IOException;
import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@AutoConfigureObservability
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:h2:mem:ledgerpulse_webhooks_ping_summary_test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1;INIT=CREATE SCHEMA IF NOT EXISTS webhooks"
})
class WebhookPingAndSummaryIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JwtService jwtService;

    @Autowired
    private WebhookEndpointRepository endpointRepository;

    @Autowired
    private WebhookDeliveryRepository deliveryRepository;

    @Autowired
    private WebhookDeliveryAttemptRepository attemptRepository;

    @Autowired
    private HmacSignatureService hmacSignatureService;

    private MockWebServer mockWebServer;
    private String adminToken;
    private String analystToken;
    private String viewerToken;

    @BeforeEach
    void setUp() throws IOException {
        mockWebServer = new MockWebServer();
        mockWebServer.start();
        adminToken = tokenFor(UserRole.ADMIN, "ping.admin@ledgerpulse.dev");
        analystToken = tokenFor(UserRole.ANALYST, "ping.analyst@ledgerpulse.dev");
        viewerToken = tokenFor(UserRole.VIEWER, "ping.viewer@ledgerpulse.dev");
    }

    @AfterEach
    void tearDown() throws IOException {
        if (mockWebServer != null) {
            mockWebServer.shutdown();
        }
    }

    @Test
    void shouldExecuteSignedTestPingWithoutPersistingHistoryAndReturnWebhookSummary() throws Exception {
        long baselineTotalEndpoints = endpointRepository.count();
        long baselineActiveEndpoints = endpointRepository.countByStatus(WebhookEndpointStatus.ACTIVE);
        long baselinePausedEndpoints = endpointRepository.countByStatus(WebhookEndpointStatus.PAUSED);

        String signingSecret = "whsec_test_ping_secret_v13_2026";
        UUID merchantId = UUID.randomUUID();
        WebhookEndpoint activeEndpoint = endpointRepository.saveAndFlush(new WebhookEndpoint(
                UUID.randomUUID(),
                merchantId,
                mockWebServer.url("/ping-target").toString(),
                signingSecret,
                "Active Ping Sink",
                WebhookEndpointStatus.ACTIVE
        ));
        WebhookEndpoint pausedEndpoint = endpointRepository.saveAndFlush(new WebhookEndpoint(
                UUID.randomUUID(),
                merchantId,
                mockWebServer.url("/paused-target").toString(),
                "whsec_paused_secret_2026",
                "Paused Sink",
                WebhookEndpointStatus.PAUSED
        ));

        // 1. Auth & RBAC & 404 checks for test-ping and summary
        mockMvc.perform(post("/api/v1/webhooks/endpoints/{endpointId}/test-ping", activeEndpoint.getId()))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(get("/api/v1/webhooks/summary"))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(post("/api/v1/webhooks/endpoints/{endpointId}/test-ping", activeEndpoint.getId())
                        .header("Authorization", "Bearer " + viewerToken))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/forbidden"));

        mockMvc.perform(post("/api/v1/webhooks/endpoints/{endpointId}/test-ping", UUID.randomUUID())
                        .header("Authorization", "Bearer " + analystToken))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/resource-not-found"));

        // 2. Successful test-ping (200 OK) with HMAC verification and NO delivery persistence
        mockWebServer.enqueue(new MockResponse().setResponseCode(200));
        String correlationId = UUID.randomUUID().toString();

        MvcResult okPingResult = mockMvc.perform(post("/api/v1/webhooks/endpoints/{endpointId}/test-ping", activeEndpoint.getId())
                        .header("Authorization", "Bearer " + analystToken)
                        .header("X-Correlation-Id", correlationId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.endpointId").value(activeEndpoint.getId().toString()))
                .andExpect(jsonPath("$.targetUrl").value(activeEndpoint.getTargetUrl()))
                .andExpect(jsonPath("$.delivered").value(true))
                .andExpect(jsonPath("$.httpStatus").value(200))
                .andExpect(jsonPath("$.errorMessage").isEmpty())
                .andExpect(jsonPath("$.signatureHeader").isNotEmpty())
                .andExpect(jsonPath("$.testedAt").isNotEmpty())
                .andReturn();

        JsonNode okPingJson = objectMapper.readTree(okPingResult.getResponse().getContentAsString());
        RecordedRequest okRequest = mockWebServer.takeRequest();
        assertThat(okRequest.getHeader("X-Correlation-Id")).isEqualTo(correlationId);
        assertThat(okRequest.getHeader("X-LedgerPulse-Event-Id")).isNotBlank();
        String sigHeader = okRequest.getHeader("X-LedgerPulse-Signature");
        assertThat(sigHeader).isEqualTo(okPingJson.get("signatureHeader").asText());

        String rawPayload = okRequest.getBody().readUtf8();
        JsonNode envelopeJson = objectMapper.readTree(rawPayload);
        assertThat(envelopeJson.get("eventType").asText()).isEqualTo("webhook.ping");
        assertThat(envelopeJson.get("merchantId").asText()).isEqualTo(merchantId.toString());
        long ts = Long.parseLong(sigHeader.split(",")[0].substring(2));
        assertThat(sigHeader).isEqualTo(hmacSignatureService.sign(signingSecret, rawPayload, ts));

        assertThat(deliveryRepository.count()).isZero();
        assertThat(attemptRepository.count()).isZero();

        // 3. Failing test-ping (500 Internal Server Error) -> delivered=false, still NO delivery/DLQ persistence
        mockWebServer.enqueue(new MockResponse().setResponseCode(500));

        mockMvc.perform(post("/api/v1/webhooks/endpoints/{endpointId}/test-ping", activeEndpoint.getId())
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.endpointId").value(activeEndpoint.getId().toString()))
                .andExpect(jsonPath("$.delivered").value(false))
                .andExpect(jsonPath("$.httpStatus").value(500))
                .andExpect(jsonPath("$.errorMessage").value("Webhook target returned HTTP 500"));

        mockWebServer.takeRequest();
        assertThat(deliveryRepository.count()).isZero();
        assertThat(attemptRepository.count()).isZero();

        // 4. Populate deliveries across statuses to validate GET /api/v1/webhooks/summary
        WebhookDelivery delivered = new WebhookDelivery(
                UUID.randomUUID(),
                UUID.randomUUID(),
                activeEndpoint.getId(),
                merchantId,
                "payment.settled",
                UUID.randomUUID().toString(),
                "{}",
                4
        );
        delivered.recordAttemptOutcome(1, 200, 10L, "t=1,v1=aa", null, false, false, Instant.now());
        deliveryRepository.saveAndFlush(delivered);

        WebhookDelivery pending = new WebhookDelivery(
                UUID.randomUUID(),
                UUID.randomUUID(),
                pausedEndpoint.getId(),
                merchantId,
                "payout.settled",
                UUID.randomUUID().toString(),
                "{}",
                4
        );
        deliveryRepository.saveAndFlush(pending);

        WebhookDelivery retrying = new WebhookDelivery(
                UUID.randomUUID(),
                UUID.randomUUID(),
                activeEndpoint.getId(),
                merchantId,
                "dispute.opened",
                UUID.randomUUID().toString(),
                "{}",
                4
        );
        retrying.recordAttemptOutcome(1, 500, 20L, "t=1,v1=bb", "HTTP 500", true, false, Instant.now());
        deliveryRepository.saveAndFlush(retrying);

        WebhookDelivery dlq = new WebhookDelivery(
                UUID.randomUUID(),
                UUID.randomUUID(),
                activeEndpoint.getId(),
                merchantId,
                "transfer.completed",
                UUID.randomUUID().toString(),
                "{}",
                4
        );
        dlq.recordAttemptOutcome(4, 500, 30L, "t=1,v1=cc", "HTTP 500", true, false, Instant.now());
        deliveryRepository.saveAndFlush(dlq);

        assertThat(dlq.getStatus()).isEqualTo(WebhookDeliveryStatus.DLQ);

        // VIEWER can read /api/v1/webhooks/summary; average of latencies (10, 20, 30) = 20.0
        mockMvc.perform(get("/api/v1/webhooks/summary")
                        .header("Authorization", "Bearer " + viewerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalEndpoints").value(baselineTotalEndpoints + 2))
                .andExpect(jsonPath("$.activeEndpoints").value(baselineActiveEndpoints + 1))
                .andExpect(jsonPath("$.pausedEndpoints").value(baselinePausedEndpoints + 1))
                .andExpect(jsonPath("$.totalDeliveries").value(4))
                .andExpect(jsonPath("$.deliveredCount").value(1))
                .andExpect(jsonPath("$.pendingCount").value(1))
                .andExpect(jsonPath("$.retryingCount").value(1))
                .andExpect(jsonPath("$.dlqCount").value(1))
                .andExpect(jsonPath("$.averageLatencyMs").value(20.0));

        // 5. Prometheus metric webhook_test_pings_total{outcome="success"|"failure"}
        String promBody = mockMvc.perform(get("/actuator/prometheus"))
                .andExpect(status().isOk())
                .andReturn()
                .getResponse()
                .getContentAsString();

        assertThat(promBody).contains("webhook_test_pings_total");
        assertThat(promBody).contains("outcome=\"success\"");
        assertThat(promBody).contains("outcome=\"failure\"");
    }

    private String tokenFor(UserRole role, String email) {
        return jwtService.generateToken(new AuthenticatedOperator(
                UUID.randomUUID(),
                "Operator " + role.name(),
                email,
                role
        ));
    }
}
