package dev.ledgerpulse.core.outbox;

import com.fasterxml.jackson.databind.ObjectMapper;
import dev.ledgerpulse.core.audit.domain.OperatorAuditLog;
import dev.ledgerpulse.core.audit.repository.OperatorAuditLogRepository;
import dev.ledgerpulse.core.auth.service.DevIdentitySeeder;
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

import java.time.Instant;
import java.util.List;
import java.util.Map;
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
        "spring.datasource.url=jdbc:h2:mem:ledgerpulse_admin_outbox_test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1;INIT=CREATE SCHEMA IF NOT EXISTS ledger_core"
})
class AdminOutboxIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private OutboxEventRepository outboxEventRepository;

    @Autowired
    private OperatorAuditLogRepository auditLogRepository;

    @Test
    void shouldInspectSummaryFilterEventsRequeueFailedAndRecordAuditAndMetrics() throws Exception {
        String adminJwt = login("admin@ledgerpulse.dev", "LedgerPulse@2026");
        String analystJwt = login("analyst@ledgerpulse.dev", "LedgerPulse@2026");
        String viewerJwt = login("viewer@ledgerpulse.dev", "LedgerPulse@2026");

        UUID merchantId = UUID.fromString("7b92c3e0-1f42-4876-a1e2-901283471234");

        OutboxEvent pendingEvent = outboxEventRepository.saveAndFlush(new OutboxEvent(
                UUID.randomUUID(),
                "PAYMENT",
                UUID.randomUUID(),
                merchantId,
                "payment.settled",
                UUID.randomUUID().toString(),
                "{}"
        ));

        OutboxEvent publishedEvent = new OutboxEvent(
                UUID.randomUUID(),
                "PAYOUT",
                UUID.randomUUID(),
                merchantId,
                "payout.settled",
                UUID.randomUUID().toString(),
                "{}"
        );
        publishedEvent.markPublished(Instant.now());
        outboxEventRepository.saveAndFlush(publishedEvent);

        OutboxEvent failedEvent1 = new OutboxEvent(
                UUID.randomUUID(),
                "DISPUTE",
                UUID.randomUUID(),
                merchantId,
                "dispute.opened",
                UUID.randomUUID().toString(),
                "{}"
        );
        failedEvent1.recordFailure("RabbitMQ connection refused", 1);
        outboxEventRepository.saveAndFlush(failedEvent1);

        OutboxEvent failedEvent2 = new OutboxEvent(
                UUID.randomUUID(),
                "TRANSFER",
                UUID.randomUUID(),
                merchantId,
                "transfer.completed",
                UUID.randomUUID().toString(),
                "{}"
        );
        failedEvent2.recordFailure("Broker timeout", 1);
        outboxEventRepository.saveAndFlush(failedEvent2);

        // 1. Summary & listing RBAC (VIEWER and X-API-Key -> 403; ANALYST -> 200)
        mockMvc.perform(get("/api/v1/admin/outbox/summary")
                        .header("Authorization", "Bearer " + viewerJwt))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/admin/outbox/events")
                        .header("X-API-Key", DevIdentitySeeder.DEV_MERCHANT_API_KEY))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/admin/outbox/summary")
                        .header("Authorization", "Bearer " + analystJwt))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalEvents").value(4))
                .andExpect(jsonPath("$.pendingCount").value(1))
                .andExpect(jsonPath("$.publishedCount").value(1))
                .andExpect(jsonPath("$.failedCount").value(2));

        mockMvc.perform(get("/api/v1/admin/outbox/events")
                        .header("Authorization", "Bearer " + analystJwt)
                        .param("status", "FAILED")
                        .param("aggregateType", "DISPUTE"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.items[0].id").value(failedEvent1.getId().toString()))
                .andExpect(jsonPath("$.items[0].eventType").value("dispute.opened"));

        // 2. Requeue RBAC (ANALYST -> 403) + 404 + 409 invalid state
        mockMvc.perform(post("/api/v1/admin/outbox/events/{eventId}/requeue", failedEvent1.getId())
                        .header("Authorization", "Bearer " + analystJwt))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/admin/outbox/requeue-failed")
                        .header("Authorization", "Bearer " + analystJwt))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/admin/outbox/events/{eventId}/requeue", UUID.randomUUID())
                        .header("Authorization", "Bearer " + adminJwt))
                .andExpect(status().isNotFound());

        mockMvc.perform(post("/api/v1/admin/outbox/events/{eventId}/requeue", pendingEvent.getId())
                        .header("Authorization", "Bearer " + adminJwt))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/invalid-payment-state"));

        // 3. Single requeue FAILED -> PENDING
        mockMvc.perform(post("/api/v1/admin/outbox/events/{eventId}/requeue", failedEvent1.getId())
                        .header("Authorization", "Bearer " + adminJwt))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(failedEvent1.getId().toString()))
                .andExpect(jsonPath("$.status").value("PENDING"))
                .andExpect(jsonPath("$.attempts").value(0))
                .andExpect(jsonPath("$.lastError").isEmpty())
                .andExpect(jsonPath("$.publishedAt").isEmpty());

        // 4. Batch requeue remaining FAILED events -> PENDING
        mockMvc.perform(post("/api/v1/admin/outbox/requeue-failed")
                        .header("Authorization", "Bearer " + adminJwt))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.requeuedCount").value(1))
                .andExpect(jsonPath("$.eventIds[0]").value(failedEvent2.getId().toString()));

        mockMvc.perform(get("/api/v1/admin/outbox/summary")
                        .header("Authorization", "Bearer " + adminJwt))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.pendingCount").value(3))
                .andExpect(jsonPath("$.failedCount").value(0));

        // 5. Audit logs & Prometheus metrics
        List<OperatorAuditLog> auditLogs = auditLogRepository.findAll();
        assertThat(auditLogs).extracting(OperatorAuditLog::getAction)
                .containsExactlyInAnyOrder("OUTBOX_EVENT_REQUEUED", "OUTBOX_FAILED_REQUEUED");

        mockMvc.perform(get("/actuator/prometheus"))
                .andExpect(status().isOk())
                .andExpect(res -> {
                    String body = res.getResponse().getContentAsString();
                    assertThat(body).contains("ledger_outbox_requeues_total");
                    assertThat(body).contains("mode=\"single\"");
                    assertThat(body).contains("mode=\"batch\"");
                });
    }

    private String login(String email, String password) throws Exception {
        MvcResult result = mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("email", email, "password", password))))
                .andExpect(status().isOk())
                .andReturn();
        return objectMapper.readTree(result.getResponse().getContentAsString()).get("accessToken").asText();
    }
}
