package dev.ledgerpulse.core.audit;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import dev.ledgerpulse.core.auth.domain.Merchant;
import dev.ledgerpulse.core.auth.domain.MerchantStatus;
import dev.ledgerpulse.core.auth.repository.MerchantRepository;
import dev.ledgerpulse.core.auth.service.DevIdentitySeeder;
import dev.ledgerpulse.core.ledger.domain.Account;
import dev.ledgerpulse.core.ledger.domain.AccountStatus;
import dev.ledgerpulse.core.ledger.domain.AccountType;
import dev.ledgerpulse.core.ledger.repository.AccountRepository;
import dev.ledgerpulse.core.security.ApiKeyHasher;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.actuate.observability.AutoConfigureObservability;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureMockMvc
@AutoConfigureObservability
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:h2:mem:ledgerpulse_audit_freeze_test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1;INIT=CREATE SCHEMA IF NOT EXISTS ledger_core"
})
class OperatorAuditAndAccountFreezeIntegrationTest {

    @LocalServerPort
    private int port;

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private MerchantRepository merchantRepository;

    @Autowired
    private AccountRepository accountRepository;

    @Test
    void shouldFreezeUnfreezeAccountEmitSseRecordAuditTrailExportCsvAndAuditMerchants() throws Exception {
        String adminJwt = login("admin@ledgerpulse.dev", "LedgerPulse@2026");
        String analystJwt = login("analyst@ledgerpulse.dev", "LedgerPulse@2026");
        String viewerJwt = login("viewer@ledgerpulse.dev", "LedgerPulse@2026");

        UUID merchantId = UUID.randomUUID();
        String merchantApiKey = "lp_audit_merchant_" + UUID.randomUUID();
        merchantRepository.saveAndFlush(new Merchant(
                merchantId,
                "Audit Isolated Merchant",
                ApiKeyHasher.sha256Hex(merchantApiKey),
                250,
                MerchantStatus.ACTIVE
        ));

        Account merchantAccount = accountRepository.saveAndFlush(new Account(
                UUID.randomUUID(),
                merchantId,
                AccountType.MERCHANT,
                "Audit Merchant Main",
                "BRL",
                AccountStatus.ACTIVE
        ));
        Account escrowAccount = accountRepository
                .findFirstByAccountTypeAndStatusOrderByCreatedAtAsc(AccountType.ESCROW, AccountStatus.ACTIVE)
                .orElseThrow();

        // 1. RBAC & Systemic Account protection on PATCH /api/v1/accounts/{id}/status
        mockMvc.perform(patch("/api/v1/accounts/{id}/status", merchantAccount.getId())
                        .header("Authorization", "Bearer " + analystJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"BLOCKED\",\"reason\":\"Analyst nao permitido\"}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(patch("/api/v1/accounts/{id}/status", merchantAccount.getId())
                        .header("Authorization", "Bearer " + viewerJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"BLOCKED\"}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(patch("/api/v1/accounts/{id}/status", UUID.randomUUID())
                        .header("Authorization", "Bearer " + adminJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"BLOCKED\"}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/resource-not-found"));

        mockMvc.perform(patch("/api/v1/accounts/{id}/status", escrowAccount.getId())
                        .header("Authorization", "Bearer " + adminJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"BLOCKED\",\"reason\":\"Tentativa em ESCROW\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/validation-error"));

        // 2. Open live SSE stream to verify post-commit account.status_changed emission
        HttpClient sseClient = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
        HttpRequest sseRequest = HttpRequest.newBuilder()
                .uri(URI.create("http://localhost:" + port + "/api/v1/stream/events"))
                .header("Authorization", "Bearer " + analystJwt)
                .header("Accept", MediaType.TEXT_EVENT_STREAM_VALUE)
                .GET()
                .build();
        HttpResponse<InputStream> sseResponse = sseClient.send(sseRequest, HttpResponse.BodyHandlers.ofInputStream());
        assertThat(sseResponse.statusCode()).isEqualTo(200);

        try (InputStream bodyStream = sseResponse.body();
             BufferedReader reader = new BufferedReader(new InputStreamReader(bodyStream, StandardCharsets.UTF_8))) {

            String initialConnected = readSseBlock(reader);
            assertThat(initialConnected).contains("event:connected");

            String correlationId = UUID.randomUUID().toString();
            mockMvc.perform(patch("/api/v1/accounts/{id}/status", merchantAccount.getId())
                            .header("Authorization", "Bearer " + adminJwt)
                            .header("X-Correlation-Id", correlationId)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"status\":\"BLOCKED\",\"reason\":\"Revisao preventiva, lote \\\"A\\\"\"}"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.id").value(merchantAccount.getId().toString()))
                    .andExpect(jsonPath("$.status").value("BLOCKED"));

            String sseBlock = readSseBlock(reader);
            assertThat(sseBlock).contains("event:account.status_changed");
            assertThat(sseBlock).contains(merchantAccount.getId().toString());
            assertThat(sseBlock).contains("\"status\":\"BLOCKED\"");
        }

        // Blocked account cannot accept movements
        mockMvc.perform(post("/api/v1/payments")
                        .header("X-API-Key", merchantApiKey)
                        .header("Idempotency-Key", "pay-blocked-" + UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "payerId", "payer-blocked-01",
                                "amountCents", 5_000L,
                                "currency", "BRL",
                                "paymentMethod", "PIX"
                        ))))
                .andExpect(status().isBadRequest());

        // 3. Unfreeze account (ACTIVE)
        mockMvc.perform(patch("/api/v1/accounts/{id}/status", merchantAccount.getId())
                        .header("Authorization", "Bearer " + adminJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"ACTIVE\",\"reason\":\"Compliance liberado\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ACTIVE"));

        // 4. Audit trail recorded for AdminMerchantService actions without leaking raw API key
        MvcResult createMerchantRes = mockMvc.perform(post("/api/v1/admin/merchants")
                        .header("Authorization", "Bearer " + adminJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Audited Store\",\"defaultFeeBps\":250}"))
                .andExpect(status().isCreated())
                .andReturn();
        JsonNode createdMerchant = objectMapper.readTree(createMerchantRes.getResponse().getContentAsString());
        UUID createdMerchantId = UUID.fromString(createdMerchant.get("id").asText());
        String issuedApiKey = createdMerchant.get("apiKey").asText();

        mockMvc.perform(patch("/api/v1/admin/merchants/{merchantId}/status", createdMerchantId)
                        .header("Authorization", "Bearer " + adminJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"SUSPENDED\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/admin/merchants/{merchantId}/rotate-api-key", createdMerchantId)
                        .header("Authorization", "Bearer " + adminJwt))
                .andExpect(status().isOk());

        // 5. Audit log query & RBAC & CSV Export
        mockMvc.perform(get("/api/v1/admin/audit-logs")
                        .header("Authorization", "Bearer " + viewerJwt))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/admin/audit-logs")
                        .header("X-API-Key", DevIdentitySeeder.DEV_MERCHANT_API_KEY))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/admin/audit-logs/export.csv")
                        .header("Authorization", "Bearer " + viewerJwt))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/admin/audit-logs")
                        .header("Authorization", "Bearer " + analystJwt)
                        .param("action", "ACCOUNT_STATUS_CHANGED")
                        .param("resourceType", "ACCOUNT")
                        .param("actorEmail", "admin@ledgerpulse.dev"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(2))
                .andExpect(jsonPath("$.items[0].actorUserId").value("11111111-1111-4111-8111-111111111111"))
                .andExpect(jsonPath("$.items[0].actorEmail").value("admin@ledgerpulse.dev"))
                .andExpect(jsonPath("$.items[0].actorRole").value("ADMIN"))
                .andExpect(jsonPath("$.items[0].action").value("ACCOUNT_STATUS_CHANGED"))
                .andExpect(jsonPath("$.items[0].resourceId").value(merchantAccount.getId().toString()));

        mockMvc.perform(get("/api/v1/admin/audit-logs")
                        .header("Authorization", "Bearer " + analystJwt)
                        .param("resourceType", "MERCHANT"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(3))
                .andExpect(content().string(not(containsString(issuedApiKey))));

        MvcResult csvResult = mockMvc.perform(get("/api/v1/admin/audit-logs/export.csv")
                        .header("Authorization", "Bearer " + analystJwt)
                        .param("action", "ACCOUNT_STATUS_CHANGED")
                        .param("resourceType", "ACCOUNT")
                        .param("actorEmail", "admin@ledgerpulse.dev"))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Type", org.hamcrest.Matchers.startsWith("text/csv")))
                .andExpect(header().string("Content-Disposition",
                        "attachment; filename=\"ledgerpulse-operator-audit-logs.csv\""))
                .andReturn();

        String csvBody = csvResult.getResponse().getContentAsString(StandardCharsets.UTF_8);
        String[] lines = csvBody.split("\n");
        assertThat(lines).hasSize(3);
        assertThat(lines[0]).isEqualTo(
                "id,createdAt,actorUserId,actorEmail,actorRole,action,resourceType,resourceId,correlationId,detailsJson"
        );
        assertThat(csvBody).contains("\"{\"\"previousStatus\"\":\"\"ACTIVE\"\",\"\"newStatus\"\":\"\"BLOCKED\"\"");

        // 6. Prometheus metric ledger_account_status_changes_total
        mockMvc.perform(get("/actuator/prometheus"))
                .andExpect(status().isOk())
                .andExpect(res -> {
                    String body = res.getResponse().getContentAsString();
                    assertThat(body).contains("ledger_account_status_changes_total");
                    assertThat(body).contains("status=\"BLOCKED\"");
                    assertThat(body).contains("status=\"ACTIVE\"");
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

    private static String readSseBlock(BufferedReader reader) throws Exception {
        StringBuilder sb = new StringBuilder();
        String line;
        while ((line = reader.readLine()) != null) {
            if (line.isEmpty()) {
                if (!sb.isEmpty()) {
                    return sb.toString();
                }
                continue;
            }
            sb.append(line).append('\n');
        }
        return sb.toString();
    }
}
