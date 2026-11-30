package dev.ledgerpulse.core.auth;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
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
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:h2:mem:ledgerpulse_admin_merchant_test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1;INIT=CREATE SCHEMA IF NOT EXISTS ledger_core"
})
class AdminMerchantIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Test
    void shouldProvisionMerchantSuspendReactivateRotateApiKeyAndProtectRbac() throws Exception {
        String adminJwt = login("admin@ledgerpulse.dev", "LedgerPulse@2026");
        String analystJwt = login("analyst@ledgerpulse.dev", "LedgerPulse@2026");
        String viewerJwt = login("viewer@ledgerpulse.dev", "LedgerPulse@2026");

        // 1. Strict ADMIN-only RBAC on /api/v1/admin/merchants*
        mockMvc.perform(get("/api/v1/admin/merchants")
                        .header("Authorization", "Bearer " + analystJwt))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/admin/merchants")
                        .header("Authorization", "Bearer " + viewerJwt))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/admin/merchants")
                        .header("X-API-Key", DevIdentitySeeder.DEV_MERCHANT_API_KEY))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/admin/merchants")
                        .header("Authorization", "Bearer " + analystJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Blocked Merchant\",\"defaultFeeBps\":250}"))
                .andExpect(status().isForbidden());

        // 2. ADMIN creates merchant -> lp_live_<48 hex> one-time reveal + MERCHANT BRL account
        MvcResult createResult = mockMvc.perform(post("/api/v1/admin/merchants")
                        .header("Authorization", "Bearer " + adminJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "name", "Beta Marketplace Ltd",
                                "defaultFeeBps", 275
                        ))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.name").value("Beta Marketplace Ltd"))
                .andExpect(jsonPath("$.defaultFeeBps").value(275))
                .andExpect(jsonPath("$.status").value("ACTIVE"))
                .andExpect(jsonPath("$.primaryAccountId").isNotEmpty())
                .andReturn();

        JsonNode createdJson = objectMapper.readTree(createResult.getResponse().getContentAsString());
        UUID merchantId = UUID.fromString(createdJson.get("id").asText());
        UUID primaryAccountId = UUID.fromString(createdJson.get("primaryAccountId").asText());
        String initialApiKey = createdJson.get("apiKey").asText();
        String initialFingerprint = createdJson.get("apiKeyFingerprint").asText();

        assertThat(initialApiKey).matches("^lp_live_[a-f0-9]{48}$");
        assertThat(initialFingerprint).matches("^[a-f0-9]{8}\\.\\.\\.$");

        // Primary account provisioned in BRL with MERCHANT type
        mockMvc.perform(get("/api/v1/accounts/{id}", primaryAccountId)
                        .header("Authorization", "Bearer " + viewerJwt))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accountType").value("MERCHANT"))
                .andExpect(jsonPath("$.currency").value("BRL"))
                .andExpect(jsonPath("$.holderName").value("Beta Marketplace Ltd Main"));

        // GET /api/v1/admin/merchants never leaks raw API key
        mockMvc.perform(get("/api/v1/admin/merchants")
                        .header("Authorization", "Bearer " + adminJwt)
                        .param("status", "ACTIVE"))
                .andExpect(status().isOk())
                .andExpect(content().string(containsString(initialFingerprint)))
                .andExpect(content().string(not(containsString(initialApiKey))));

        // Newly issued X-API-Key authenticates on /api/v1/merchants/me
        mockMvc.perform(get("/api/v1/merchants/me")
                        .header("X-API-Key", initialApiKey))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(merchantId.toString()))
                .andExpect(jsonPath("$.name").value("Beta Marketplace Ltd"));

        // 3. Suspend merchant -> X-API-Key rejected (401), then reactivate
        mockMvc.perform(patch("/api/v1/admin/merchants/{merchantId}/status", merchantId)
                        .header("Authorization", "Bearer " + adminJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"SUSPENDED\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("SUSPENDED"));

        mockMvc.perform(get("/api/v1/merchants/me")
                        .header("X-API-Key", initialApiKey))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(patch("/api/v1/admin/merchants/{merchantId}/status", merchantId)
                        .header("Authorization", "Bearer " + adminJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"ACTIVE\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ACTIVE"));

        // 4. Rotate API key -> old key stops working, new key works & metric increments
        MvcResult rotateResult = mockMvc.perform(post("/api/v1/admin/merchants/{merchantId}/rotate-api-key", merchantId)
                        .header("Authorization", "Bearer " + adminJwt))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.merchantId").value(merchantId.toString()))
                .andExpect(jsonPath("$.name").value("Beta Marketplace Ltd"))
                .andExpect(jsonPath("$.rotatedAt").isNotEmpty())
                .andReturn();

        JsonNode rotatedJson = objectMapper.readTree(rotateResult.getResponse().getContentAsString());
        String rotatedApiKey = rotatedJson.get("apiKey").asText();
        String rotatedFingerprint = rotatedJson.get("apiKeyFingerprint").asText();

        assertThat(rotatedApiKey).matches("^lp_live_[a-f0-9]{48}$");
        assertThat(rotatedApiKey).isNotEqualTo(initialApiKey);
        assertThat(rotatedFingerprint).matches("^[a-f0-9]{8}\\.\\.\\.$");

        mockMvc.perform(get("/api/v1/merchants/me")
                        .header("X-API-Key", initialApiKey))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(get("/api/v1/merchants/me")
                        .header("X-API-Key", rotatedApiKey))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(merchantId.toString()));

        mockMvc.perform(get("/actuator/prometheus"))
                .andExpect(status().isOk())
                .andExpect(res -> assertThat(res.getResponse().getContentAsString())
                        .contains("ledger_merchant_api_key_rotations_total"));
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
