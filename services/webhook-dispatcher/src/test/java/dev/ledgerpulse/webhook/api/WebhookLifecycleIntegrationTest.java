package dev.ledgerpulse.webhook.api;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import dev.ledgerpulse.webhook.domain.WebhookDelivery;
import dev.ledgerpulse.webhook.domain.WebhookDeliveryStatus;
import dev.ledgerpulse.webhook.domain.WebhookEndpoint;
import dev.ledgerpulse.webhook.domain.WebhookEndpointStatus;
import dev.ledgerpulse.webhook.messaging.WebhookEventMessage;
import dev.ledgerpulse.webhook.repository.WebhookDeliveryRepository;
import dev.ledgerpulse.webhook.repository.WebhookEndpointRepository;
import dev.ledgerpulse.webhook.security.AuthenticatedOperator;
import dev.ledgerpulse.webhook.security.JwtService;
import dev.ledgerpulse.webhook.security.UserRole;
import dev.ledgerpulse.webhook.service.HmacSignatureService;
import dev.ledgerpulse.webhook.service.WebhookDeliveryEngine;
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
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.io.IOException;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@AutoConfigureObservability
@ActiveProfiles("test")
class WebhookLifecycleIntegrationTest {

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
    private WebhookDeliveryEngine deliveryEngine;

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
        adminToken = tokenFor(UserRole.ADMIN, "lifecycle.admin@ledgerpulse.dev");
        analystToken = tokenFor(UserRole.ANALYST, "lifecycle.analyst@ledgerpulse.dev");
        viewerToken = tokenFor(UserRole.VIEWER, "lifecycle.viewer@ledgerpulse.dev");
    }

    @AfterEach
    void tearDown() throws IOException {
        if (mockWebServer != null) {
            mockWebServer.shutdown();
        }
    }

    @Test
    void shouldManageEndpointLifecycleRotateHmacSecretWithOneTimeRevealAndReplayDlqBatch() throws Exception {
        UUID merchantId = UUID.randomUUID();
        WebhookEndpoint endpoint = endpointRepository.saveAndFlush(new WebhookEndpoint(
                UUID.randomUUID(),
                merchantId,
                mockWebServer.url("/webhook-sink").toString(),
                "whsec_initial_lifecycle_secret_2026",
                "Lifecycle Integration Sink",
                WebhookEndpointStatus.ACTIVE
        ));

        // 1. RBAC & 404 checks for PATCH /status and POST /rotate-secret
        mockMvc.perform(patch("/api/v1/webhooks/endpoints/{endpointId}/status", endpoint.getId())
                        .header("Authorization", "Bearer " + analystToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"PAUSED\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/forbidden"));

        mockMvc.perform(patch("/api/v1/webhooks/endpoints/{endpointId}/status", endpoint.getId())
                        .header("Authorization", "Bearer " + viewerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"PAUSED\"}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(patch("/api/v1/webhooks/endpoints/{endpointId}/status", UUID.randomUUID())
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"PAUSED\"}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/resource-not-found"));

        mockMvc.perform(post("/api/v1/webhooks/endpoints/{endpointId}/rotate-secret", endpoint.getId())
                        .header("Authorization", "Bearer " + analystToken))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/webhooks/endpoints/{endpointId}/rotate-secret", UUID.randomUUID())
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/resource-not-found"));

        // 2. ADMIN pauses endpoint -> automatic dispatch skips PAUSED endpoint
        mockMvc.perform(patch("/api/v1/webhooks/endpoints/{endpointId}/status", endpoint.getId())
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"PAUSED\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(endpoint.getId().toString()))
                .andExpect(jsonPath("$.status").value("PAUSED"));

        WebhookEventMessage skippedEvent = new WebhookEventMessage(
                UUID.randomUUID(),
                "dispute.opened",
                "1.0",
                Instant.now(),
                UUID.randomUUID().toString(),
                merchantId,
                Map.of("amountCents", 5_000L)
        );
        var skippedResults = deliveryEngine.dispatchEvent(skippedEvent, objectMapper.writeValueAsString(skippedEvent));
        assertThat(skippedResults).isEmpty();
        assertThat(mockWebServer.getRequestCount()).isZero();

        // Reactivate endpoint
        mockMvc.perform(patch("/api/v1/webhooks/endpoints/{endpointId}/status", endpoint.getId())
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"ACTIVE\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ACTIVE"));

        // 3. ADMIN rotates HMAC secret -> one-time reveal in response, masked in GET /endpoints
        MvcResult rotateResult = mockMvc.perform(post("/api/v1/webhooks/endpoints/{endpointId}/rotate-secret", endpoint.getId())
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.endpointId").value(endpoint.getId().toString()))
                .andExpect(jsonPath("$.merchantId").value(merchantId.toString()))
                .andExpect(jsonPath("$.rotatedAt").isNotEmpty())
                .andReturn();

        JsonNode rotateJson = objectMapper.readTree(rotateResult.getResponse().getContentAsString());
        String newSigningSecret = rotateJson.get("signingSecret").asText();
        String newSecretPreview = rotateJson.get("secretPreview").asText();

        assertThat(newSigningSecret).matches("^whsec_[a-f0-9]{64}$");
        assertThat(newSecretPreview).isEqualTo("whsec_****" + newSigningSecret.substring(newSigningSecret.length() - 4));

        mockMvc.perform(get("/api/v1/webhooks/endpoints")
                        .header("Authorization", "Bearer " + viewerToken)
                        .param("merchantId", merchantId.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].secretPreview").value(newSecretPreview))
                .andExpect(content().string(not(containsString(newSigningSecret))));

        // 4. Create 2 DLQ deliveries + 1 PENDING delivery for this merchant, plus 1 DLQ for another merchant
        for (int i = 0; i < 4; i++) {
            mockWebServer.enqueue(new MockResponse().setResponseCode(500));
        }
        WebhookEventMessage dlqEvent1 = new WebhookEventMessage(
                UUID.randomUUID(),
                "dispute.opened",
                "1.0",
                Instant.now(),
                UUID.randomUUID().toString(),
                merchantId,
                Map.of("amountCents", 5_000L)
        );
        String dlqJson1 = objectMapper.writeValueAsString(dlqEvent1);
        UUID dlqDelivery1Id = null;
        for (int attempt = 1; attempt <= 4; attempt++) {
            dlqDelivery1Id = deliveryEngine.dispatchEvent(dlqEvent1, dlqJson1).getFirst().deliveryId();
        }

        for (int i = 0; i < 4; i++) {
            mockWebServer.enqueue(new MockResponse().setResponseCode(500));
        }
        WebhookEventMessage dlqEvent2 = new WebhookEventMessage(
                UUID.randomUUID(),
                "dispute.resolved",
                "1.0",
                Instant.now(),
                UUID.randomUUID().toString(),
                merchantId,
                Map.of("amountCents", 5_000L)
        );
        String dlqJson2 = objectMapper.writeValueAsString(dlqEvent2);
        UUID dlqDelivery2Id = null;
        for (int attempt = 1; attempt <= 4; attempt++) {
            dlqDelivery2Id = deliveryEngine.dispatchEvent(dlqEvent2, dlqJson2).getFirst().deliveryId();
        }

        // PENDING delivery (should NOT be picked up by replay-batch)
        deliveryRepository.saveAndFlush(new WebhookDelivery(
                UUID.randomUUID(),
                UUID.randomUUID(),
                endpoint.getId(),
                merchantId,
                "dispute.opened",
                UUID.randomUUID().toString(),
                "{}",
                4
        ));

        // Another merchant's DLQ delivery (filtered out by merchantId)
        UUID otherMerchantId = UUID.randomUUID();
        WebhookEndpoint otherEndpoint = endpointRepository.saveAndFlush(new WebhookEndpoint(
                UUID.randomUUID(),
                otherMerchantId,
                mockWebServer.url("/other-sink").toString(),
                "whsec_other_merchant_secret_2026",
                "Other Sink",
                WebhookEndpointStatus.ACTIVE
        ));
        WebhookDelivery otherDlqDelivery = new WebhookDelivery(
                UUID.randomUUID(),
                UUID.randomUUID(),
                otherEndpoint.getId(),
                otherMerchantId,
                "payment.settled",
                UUID.randomUUID().toString(),
                "{}",
                1
        );
        otherDlqDelivery.recordAttemptOutcome(1, 500, 10L, "t=1,v1=00", "HTTP 500", true, true, Instant.now());
        deliveryRepository.saveAndFlush(otherDlqDelivery);

        // VIEWER blocked on replay-batch; invalid limit -> 400
        mockMvc.perform(post("/api/v1/webhooks/dlq/replay-batch")
                        .header("Authorization", "Bearer " + viewerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/webhooks/dlq/replay-batch")
                        .header("Authorization", "Bearer " + analystToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"limit\":101}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/validation-error"));

        // 5. Batch replay: 1st returns 200 OK (DELIVERED), 2nd returns 500 (stays DLQ -> failedCount=1)
        int beforeReplayRequests = mockWebServer.getRequestCount();
        mockWebServer.enqueue(new MockResponse().setResponseCode(200));
        mockWebServer.enqueue(new MockResponse().setResponseCode(500));

        MvcResult batchResult = mockMvc.perform(post("/api/v1/webhooks/dlq/replay-batch")
                        .header("Authorization", "Bearer " + analystToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "merchantId", merchantId.toString(),
                                "limit", 25
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.requestedLimit").value(25))
                .andExpect(jsonPath("$.replayedCount").value(2))
                .andExpect(jsonPath("$.deliveredCount").value(1))
                .andExpect(jsonPath("$.failedCount").value(1))
                .andExpect(jsonPath("$.results[0].deliveryId").value(dlqDelivery1Id.toString()))
                .andExpect(jsonPath("$.results[0].status").value("DELIVERED"))
                .andExpect(jsonPath("$.results[1].deliveryId").value(dlqDelivery2Id.toString()))
                .andExpect(jsonPath("$.results[1].status").value("DLQ"))
                .andReturn();

        assertThat(batchResult.getResponse().getContentAsString()).isNotBlank();

        // Drain the 8 failure requests from setup and inspect the 2 replay requests signed with NEW secret
        for (int i = 0; i < beforeReplayRequests; i++) {
            mockWebServer.takeRequest();
        }
        RecordedRequest replayedReq1 = mockWebServer.takeRequest();
        String sig1 = replayedReq1.getHeader("X-LedgerPulse-Signature");
        assertThat(sig1).isNotBlank();
        String rawBody1 = replayedReq1.getBody().readUtf8();
        long ts1 = Long.parseLong(sig1.split(",")[0].substring(2));
        assertThat(sig1).isEqualTo(hmacSignatureService.sign(newSigningSecret, rawBody1, ts1));

        // 6. Verify Prometheus exposes v1.2 counters
        String promBody = mockMvc.perform(get("/actuator/prometheus"))
                .andExpect(status().isOk())
                .andReturn()
                .getResponse()
                .getContentAsString();

        assertThat(promBody).contains("webhook_secret_rotations_total");
        assertThat(promBody).contains("webhook_endpoint_status_changes_total");
        assertThat(promBody).contains("status=\"PAUSED\"");
        assertThat(promBody).contains("status=\"ACTIVE\"");
        assertThat(promBody).contains("webhook_dlq_replays_total");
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
