package dev.ledgerpulse.webhook.api;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import dev.ledgerpulse.webhook.domain.WebhookDeliveryStatus;
import dev.ledgerpulse.webhook.messaging.WebhookEventMessage;
import dev.ledgerpulse.webhook.repository.WebhookDeliveryRepository;
import dev.ledgerpulse.webhook.security.AuthenticatedOperator;
import dev.ledgerpulse.webhook.security.JwtService;
import dev.ledgerpulse.webhook.security.UserRole;
import dev.ledgerpulse.webhook.service.WebhookDeliveryEngine;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.MockWebServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.actuate.observability.AutoConfigureObservability;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.io.IOException;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@AutoConfigureObservability
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:h2:mem:ledgerpulse_webhooks_subscriptions_test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1;INIT=CREATE SCHEMA IF NOT EXISTS webhooks"
})
class WebhookSubscriptionsAndDetailIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JwtService jwtService;

    @Autowired
    private WebhookDeliveryEngine deliveryEngine;

    @Autowired
    private WebhookDeliveryRepository deliveryRepository;

    private MockWebServer mockWebServer;
    private String adminToken;
    private String analystToken;
    private String viewerToken;

    @BeforeEach
    void setUp() throws IOException {
        mockWebServer = new MockWebServer();
        mockWebServer.start();

        adminToken = jwtService.generateToken(new AuthenticatedOperator(
                UUID.randomUUID(),
                "Sub Admin",
                "sub.admin@ledgerpulse.dev",
                UserRole.ADMIN
        ));
        analystToken = jwtService.generateToken(new AuthenticatedOperator(
                UUID.randomUUID(),
                "Sub Analyst",
                "sub.analyst@ledgerpulse.dev",
                UserRole.ANALYST
        ));
        viewerToken = jwtService.generateToken(new AuthenticatedOperator(
                UUID.randomUUID(),
                "Sub Viewer",
                "sub.viewer@ledgerpulse.dev",
                UserRole.VIEWER
        ));
    }

    @AfterEach
    void tearDown() throws IOException {
        if (mockWebServer != null) {
            mockWebServer.shutdown();
        }
    }

    @Test
    void shouldFilterDeliveriesBySubscribedEventsResetWildcardAndFetchDeliveryDetail() throws Exception {
        UUID merchantId = UUID.randomUUID();
        String targetUrl = mockWebServer.url("/sink").toString();

        // 1. Create endpoint subscribing only to payment.settled & dispute.opened
        MvcResult createRes = mockMvc.perform(post("/api/v1/webhooks/endpoints")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "merchantId", merchantId,
                                "targetUrl", targetUrl,
                                "secret", "whsec_subscriptions_secret_2026",
                                "description", "Filtered Endpoint",
                                "subscribedEvents", List.of("payment.settled", "dispute.opened")
                        ))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.subscribedEvents[0]").value("payment.settled"))
                .andExpect(jsonPath("$.subscribedEvents[1]").value("dispute.opened"))
                .andReturn();

        UUID endpointId = UUID.fromString(
                objectMapper.readTree(createRes.getResponse().getContentAsString()).get("id").asText()
        );

        // 2. RBAC & Validation checks on PUT /subscriptions
        mockMvc.perform(put("/api/v1/webhooks/endpoints/{endpointId}/subscriptions", endpointId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"subscribedEvents\":[\"payout.settled\"]}"))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(put("/api/v1/webhooks/endpoints/{endpointId}/subscriptions", endpointId)
                        .header("Authorization", "Bearer " + analystToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"subscribedEvents\":[\"payout.settled\"]}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(put("/api/v1/webhooks/endpoints/{endpointId}/subscriptions", endpointId)
                        .header("Authorization", "Bearer " + viewerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"subscribedEvents\":[\"payout.settled\"]}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(put("/api/v1/webhooks/endpoints/{endpointId}/subscriptions", UUID.randomUUID())
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"subscribedEvents\":[\"payout.settled\"]}"))
                .andExpect(status().isNotFound());

        mockMvc.perform(put("/api/v1/webhooks/endpoints/{endpointId}/subscriptions", endpointId)
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/validation-error"));

        mockMvc.perform(put("/api/v1/webhooks/endpoints/{endpointId}/subscriptions", endpointId)
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"subscribedEvents\":[\"  \"]}") )
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/validation-error"));

        // 3. Narrow filter to ["dispute.opened"] via PUT /subscriptions
        mockMvc.perform(put("/api/v1/webhooks/endpoints/{endpointId}/subscriptions", endpointId)
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"subscribedEvents\":[\"dispute.opened\",\"dispute.opened\"]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.subscribedEvents.length()").value(1))
                .andExpect(jsonPath("$.subscribedEvents[0]").value("dispute.opened"));

        // 4. Dispatch unsubscribed payment.settled -> must be suppressed and not persisted
        UUID suppressedEventId = UUID.randomUUID();
        List<WebhookDeliveryEngine.DispatchResult> suppressedResults = deliveryEngine.dispatchEvent(
                new WebhookEventMessage(
                        suppressedEventId,
                        "payment.settled",
                        "1.0",
                        Instant.now(),
                        "corr-suppressed",
                        merchantId,
                        Map.of("paymentId", UUID.randomUUID().toString(), "amountCents", 15000L)
                ),
                null
        );
        assertThat(suppressedResults).isEmpty();
        assertThat(mockWebServer.getRequestCount()).isZero();
        assertThat(deliveryRepository.findByEventIdAndEndpointId(suppressedEventId, endpointId)).isEmpty();

        // 5. Dispatch subscribed dispute.opened -> must be delivered and inspectable by ID
        mockWebServer.enqueue(new MockResponse().setResponseCode(200).setBody("{\"ok\":true}"));
        UUID allowedEventId = UUID.randomUUID();
        List<WebhookDeliveryEngine.DispatchResult> allowedResults = deliveryEngine.dispatchEvent(
                new WebhookEventMessage(
                        allowedEventId,
                        "dispute.opened",
                        "1.0",
                        Instant.now(),
                        "corr-allowed",
                        merchantId,
                        Map.of("disputeId", UUID.randomUUID().toString(), "amountCents", 15000L)
                ),
                null
        );
        assertThat(allowedResults).hasSize(1);
        assertThat(allowedResults.get(0).status()).isEqualTo(WebhookDeliveryStatus.DELIVERED);
        UUID deliveryId = allowedResults.get(0).deliveryId();

        // 6. GET /api/v1/webhooks/deliveries/{deliveryId} auth, 404, 200 with attempts
        mockMvc.perform(get("/api/v1/webhooks/deliveries/{deliveryId}", deliveryId))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(get("/api/v1/webhooks/deliveries/{deliveryId}", UUID.randomUUID())
                        .header("Authorization", "Bearer " + viewerToken))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/resource-not-found"));

        MvcResult detailRes = mockMvc.perform(get("/api/v1/webhooks/deliveries/{deliveryId}", deliveryId)
                        .header("Authorization", "Bearer " + viewerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(deliveryId.toString()))
                .andExpect(jsonPath("$.eventId").value(allowedEventId.toString()))
                .andExpect(jsonPath("$.eventType").value("dispute.opened"))
                .andExpect(jsonPath("$.status").value("DELIVERED"))
                .andExpect(jsonPath("$.attempts.length()").value(1))
                .andExpect(jsonPath("$.attempts[0].attemptNumber").value(1))
                .andExpect(jsonPath("$.attempts[0].httpStatus").value(200))
                .andReturn();

        JsonNode detailJson = objectMapper.readTree(detailRes.getResponse().getContentAsString());
        assertThat(detailJson.get("targetUrl").asText()).isEqualTo(targetUrl);

        // 7. Reset to wildcard [] and confirm payment.settled is delivered again
        mockMvc.perform(put("/api/v1/webhooks/endpoints/{endpointId}/subscriptions", endpointId)
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"subscribedEvents\":[]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.subscribedEvents").isArray())
                .andExpect(jsonPath("$.subscribedEvents.length()").value(0));

        mockWebServer.enqueue(new MockResponse().setResponseCode(200).setBody("{\"ok\":true}"));
        List<WebhookDeliveryEngine.DispatchResult> wildcardResults = deliveryEngine.dispatchEvent(
                new WebhookEventMessage(
                        UUID.randomUUID(),
                        "payment.settled",
                        "1.0",
                        Instant.now(),
                        "corr-wildcard",
                        merchantId,
                        Map.of("paymentId", UUID.randomUUID().toString(), "amountCents", 9900L)
                ),
                null
        );
        assertThat(wildcardResults).hasSize(1);
        assertThat(wildcardResults.get(0).status()).isEqualTo(WebhookDeliveryStatus.DELIVERED);

        // 8. Verify Prometheus metric webhook_subscription_filtered_total
        mockMvc.perform(get("/actuator/prometheus"))
                .andExpect(status().isOk())
                .andExpect(res -> assertThat(res.getResponse().getContentAsString())
                        .contains("webhook_subscription_filtered_total")
                        .contains("eventType=\"payment.settled\""));
    }
}
