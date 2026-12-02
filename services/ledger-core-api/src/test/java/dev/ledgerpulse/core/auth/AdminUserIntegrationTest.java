package dev.ledgerpulse.core.auth;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import dev.ledgerpulse.core.audit.repository.OperatorAuditLogRepository;
import dev.ledgerpulse.core.auth.service.DevIdentitySeeder;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:h2:mem:ledgerpulse_admin_users_test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1;INIT=CREATE SCHEMA IF NOT EXISTS ledger_core"
})
class AdminUserIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private OperatorAuditLogRepository auditLogRepository;

    @Test
    void shouldManageOperatorUsersEnforceAdminRbacProtectSelfAccountAndAuditActions() throws Exception {
        String adminJwt = login("admin@ledgerpulse.dev", "LedgerPulse@2026");
        String analystJwt = login("analyst@ledgerpulse.dev", "LedgerPulse@2026");
        String viewerJwt = login("viewer@ledgerpulse.dev", "LedgerPulse@2026");

        // 1. RBAC: ADMIN-only endpoints
        mockMvc.perform(get("/api/v1/admin/users")
                        .header("Authorization", "Bearer " + analystJwt))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/admin/users")
                        .header("Authorization", "Bearer " + viewerJwt))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/admin/users")
                        .header("X-API-Key", DevIdentitySeeder.DEV_MERCHANT_API_KEY))
                .andExpect(status().isForbidden());

        // 2. List seeded users without passwordHash
        MvcResult listRes = mockMvc.perform(get("/api/v1/admin/users")
                        .header("Authorization", "Bearer " + adminJwt)
                        .param("role", "ADMIN")
                        .param("status", "ACTIVE"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].email").value("admin@ledgerpulse.dev"))
                .andReturn();
        assertThat(listRes.getResponse().getContentAsString()).doesNotContain("passwordHash");

        // 3. Create new operator user, reject duplicate email, verify login works
        String createdEmail = "compliance.jr@ledgerpulse.dev";
        String createdPass = "StrongPass@2026";
        MvcResult createRes = mockMvc.perform(post("/api/v1/admin/users")
                        .header("Authorization", "Bearer " + adminJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "name", "Auditor Compliance Jr",
                                "email", createdEmail,
                                "password", createdPass,
                                "role", "ANALYST"
                        ))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.name").value("Auditor Compliance Jr"))
                .andExpect(jsonPath("$.email").value(createdEmail))
                .andExpect(jsonPath("$.role").value("ANALYST"))
                .andExpect(jsonPath("$.status").value("ACTIVE"))
                .andReturn();

        assertThat(createRes.getResponse().getContentAsString()).doesNotContain("passwordHash");
        assertThat(createRes.getResponse().getContentAsString()).doesNotContain(createdPass);

        JsonNode createdJson = objectMapper.readTree(createRes.getResponse().getContentAsString());
        UUID createdUserId = UUID.fromString(createdJson.get("id").asText());

        // Duplicate email rejected with 400 validation-error
        mockMvc.perform(post("/api/v1/admin/users")
                        .header("Authorization", "Bearer " + adminJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "name", "Duplicate User",
                                "email", "COMPLIANCE.JR@ledgerpulse.dev",
                                "password", createdPass,
                                "role", "VIEWER"
                        ))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/validation-error"));

        // Newly created user can log in
        login(createdEmail, createdPass);

        // 4. Update role and verify self-demotion protection
        mockMvc.perform(patch("/api/v1/admin/users/{userId}/role", createdUserId)
                        .header("Authorization", "Bearer " + adminJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"VIEWER\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.role").value("VIEWER"));

        mockMvc.perform(patch("/api/v1/admin/users/{userId}/role", UUID.randomUUID())
                        .header("Authorization", "Bearer " + adminJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"VIEWER\"}"))
                .andExpect(status().isNotFound());

        UUID adminUserId = UUID.fromString("11111111-1111-4111-8111-111111111111");
        mockMvc.perform(patch("/api/v1/admin/users/{userId}/role", adminUserId)
                        .header("Authorization", "Bearer " + adminJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"VIEWER\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/validation-error"));

        // 5. Update status (INACTIVE blocks login) and verify self-inactivation protection
        mockMvc.perform(patch("/api/v1/admin/users/{userId}/status", adminUserId)
                        .header("Authorization", "Bearer " + adminJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"INACTIVE\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/validation-error"));

        mockMvc.perform(patch("/api/v1/admin/users/{userId}/status", createdUserId)
                        .header("Authorization", "Bearer " + adminJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"INACTIVE\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("INACTIVE"));

        mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", createdEmail,
                                "password", createdPass
                        ))))
                .andExpect(status().isUnauthorized());

        // 6. Verify audit trail and confirm secret is never recorded
        List<String> actions = auditLogRepository.findAll().stream()
                .map(entry -> entry.getAction())
                .toList();
        assertThat(actions).contains("USER_CREATED", "USER_ROLE_CHANGED", "USER_STATUS_CHANGED");
        assertThat(auditLogRepository.findAll())
                .allSatisfy(entry -> assertThat(entry.getDetailsJson()).doesNotContain(createdPass));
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
