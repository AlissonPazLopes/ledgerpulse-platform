package dev.ledgerpulse.core.paymentlink;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import dev.ledgerpulse.core.audit.repository.OperatorAuditLogRepository;
import dev.ledgerpulse.core.auth.domain.Merchant;
import dev.ledgerpulse.core.auth.domain.MerchantStatus;
import dev.ledgerpulse.core.auth.repository.MerchantRepository;
import dev.ledgerpulse.core.ledger.domain.Account;
import dev.ledgerpulse.core.ledger.domain.AccountStatus;
import dev.ledgerpulse.core.ledger.domain.AccountType;
import dev.ledgerpulse.core.ledger.repository.AccountRepository;
import dev.ledgerpulse.core.payment.domain.PaymentMethod;
import dev.ledgerpulse.core.paymentlink.domain.PaymentLink;
import dev.ledgerpulse.core.paymentlink.domain.PaymentLinkStatus;
import dev.ledgerpulse.core.paymentlink.repository.PaymentLinkRepository;
import dev.ledgerpulse.core.security.ApiKeyHasher;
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
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@AutoConfigureObservability
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:h2:mem:ledgerpulse_payment_links_test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1;INIT=CREATE SCHEMA IF NOT EXISTS ledger_core"
})
class PaymentLinkIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private MerchantRepository merchantRepository;

    @Autowired
    private AccountRepository accountRepository;

    @Autowired
    private PaymentLinkRepository paymentLinkRepository;

    @Autowired
    private OperatorAuditLogRepository auditLogRepository;

    @Test
    void shouldCreateListCheckoutIdempotentlyExpireDeactivateAndEnforceTenantIsolation() throws Exception {
        String analystJwt = login("analyst@ledgerpulse.dev", "LedgerPulse@2026");
        String viewerJwt = login("viewer@ledgerpulse.dev", "LedgerPulse@2026");

        UUID merchant1Id = UUID.randomUUID();
        String merchant1ApiKey = "lp_pl_m1_" + UUID.randomUUID();
        merchantRepository.saveAndFlush(new Merchant(
                merchant1Id,
                "PaymentLink Store 1",
                ApiKeyHasher.sha256Hex(merchant1ApiKey),
                250,
                MerchantStatus.ACTIVE
        ));
        accountRepository.saveAndFlush(new Account(
                UUID.randomUUID(),
                merchant1Id,
                AccountType.MERCHANT,
                "PL Store 1 Main",
                "BRL",
                AccountStatus.ACTIVE
        ));

        UUID merchant2Id = UUID.randomUUID();
        String merchant2ApiKey = "lp_pl_m2_" + UUID.randomUUID();
        merchantRepository.saveAndFlush(new Merchant(
                merchant2Id,
                "PaymentLink Store 2",
                ApiKeyHasher.sha256Hex(merchant2ApiKey),
                200,
                MerchantStatus.ACTIVE
        ));
        accountRepository.saveAndFlush(new Account(
                UUID.randomUUID(),
                merchant2Id,
                AccountType.MERCHANT,
                "PL Store 2 Main",
                "BRL",
                AccountStatus.ACTIVE
        ));

        // 1. RBAC & validation on POST /api/v1/payment-links
        mockMvc.perform(post("/api/v1/payment-links")
                        .header("Authorization", "Bearer " + viewerJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "merchantId", merchant1Id,
                                "title", "Plano Viewer Bloqueado",
                                "amountCents", 19_900L,
                                "currency", "BRL",
                                "allowedMethods", List.of("PIX")
                        ))))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/payment-links")
                        .header("X-API-Key", merchant1ApiKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "merchantId", merchant2Id,
                                "title", "Merchant Divergente",
                                "amountCents", 19_900L,
                                "currency", "BRL",
                                "allowedMethods", List.of("PIX")
                        ))))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/payment-links")
                        .header("Authorization", "Bearer " + analystJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "title", "Sem Merchant Id",
                                "amountCents", 19_900L,
                                "currency", "BRL",
                                "allowedMethods", List.of("PIX")
                        ))))
                .andExpect(status().isBadRequest());

        // 2. Create payment link via JWT ANALYST (maxUses = 2)
        MvcResult createRes = mockMvc.perform(post("/api/v1/payment-links")
                        .header("Authorization", "Bearer " + analystJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "merchantId", merchant1Id,
                                "title", "Plano Pro Mensal LedgerPulse",
                                "description", "Assinatura mensal gateway enterprise",
                                "amountCents", 19_900L,
                                "currency", "BRL",
                                "allowedMethods", List.of("PIX", "CARD"),
                                "maxUses", 2,
                                "expiresInHours", 72
                        ))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.merchantId").value(merchant1Id.toString()))
                .andExpect(jsonPath("$.amountCents").value(19_900))
                .andExpect(jsonPath("$.currency").value("BRL"))
                .andExpect(jsonPath("$.maxUses").value(2))
                .andExpect(jsonPath("$.currentUses").value(0))
                .andExpect(jsonPath("$.status").value("ACTIVE"))
                .andReturn();

        JsonNode createdJson = objectMapper.readTree(createRes.getResponse().getContentAsString());
        UUID linkId = UUID.fromString(createdJson.get("id").asText());
        String linkCode = createdJson.get("code").asText();
        assertThat(linkCode).startsWith("pl_");

        // 3. Listing & tenant isolation
        mockMvc.perform(get("/api/v1/payment-links")
                        .header("X-API-Key", merchant1ApiKey)
                        .param("status", "ACTIVE"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].id").value(linkId.toString()));

        mockMvc.perform(get("/api/v1/payment-links")
                        .header("X-API-Key", merchant2ApiKey))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(0));

        mockMvc.perform(get("/api/v1/payment-links/{id}", linkId)
                        .header("X-API-Key", merchant2ApiKey))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/payment-links/code/{code}", linkCode)
                        .header("Authorization", "Bearer " + viewerJwt))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(linkId.toString()));

        mockMvc.perform(get("/api/v1/payment-links/code/{code}", "pl_inexistente")
                        .header("Authorization", "Bearer " + viewerJwt))
                .andExpect(status().isNotFound());

        // 4. Checkout validation, idempotency, conflict, exhaustion
        mockMvc.perform(post("/api/v1/payment-links/{code}/checkout", linkCode)
                        .header("Authorization", "Bearer " + viewerJwt)
                        .header("Idempotency-Key", "pl-chk-viewer-" + UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"payerId\":\"cust-1\",\"paymentMethod\":\"PIX\"}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/payment-links/{code}/checkout", linkCode)
                        .header("X-API-Key", merchant2ApiKey)
                        .header("Idempotency-Key", "pl-chk-other-" + UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"payerId\":\"cust-1\",\"paymentMethod\":\"PIX\"}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/payment-links/{code}/checkout", linkCode)
                        .header("X-API-Key", merchant1ApiKey)
                        .header("Idempotency-Key", "pl-chk-method-" + UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"payerId\":\"cust-1\",\"paymentMethod\":\"BOLETO\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/validation-error"));

        String firstCheckoutKey = "pl-chk-first-" + UUID.randomUUID();
        MvcResult checkout1 = mockMvc.perform(post("/api/v1/payment-links/{code}/checkout", linkCode)
                        .header("X-API-Key", merchant1ApiKey)
                        .header("Idempotency-Key", firstCheckoutKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"payerId\":\"customer-link-001\",\"paymentMethod\":\"PIX\"}"))
                .andExpect(status().isCreated())
                .andExpect(header().doesNotExist("X-Idempotent-Replay"))
                .andExpect(jsonPath("$.merchantId").value(merchant1Id.toString()))
                .andExpect(jsonPath("$.amountCents").value(19_900))
                .andExpect(jsonPath("$.paymentMethod").value("PIX"))
                .andExpect(jsonPath("$.status").value("SETTLED"))
                .andReturn();
        String firstPaymentId = objectMapper.readTree(checkout1.getResponse().getContentAsString()).get("id").asText();

        // Identical replay does NOT increment currentUses and returns X-Idempotent-Replay: true
        mockMvc.perform(post("/api/v1/payment-links/{code}/checkout", linkCode)
                        .header("X-API-Key", merchant1ApiKey)
                        .header("Idempotency-Key", firstCheckoutKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"payerId\":\"customer-link-001\",\"paymentMethod\":\"PIX\"}"))
                .andExpect(status().isCreated())
                .andExpect(header().string("X-Idempotent-Replay", "true"))
                .andExpect(jsonPath("$.id").value(firstPaymentId));

        // Divergent payload with same Idempotency-Key returns 409 Conflict
        mockMvc.perform(post("/api/v1/payment-links/{code}/checkout", linkCode)
                        .header("X-API-Key", merchant1ApiKey)
                        .header("Idempotency-Key", firstCheckoutKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"payerId\":\"customer-divergent\",\"paymentMethod\":\"PIX\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/idempotency-conflict"));

        mockMvc.perform(get("/api/v1/payment-links/{id}", linkId)
                        .header("X-API-Key", merchant1ApiKey))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.currentUses").value(1))
                .andExpect(jsonPath("$.status").value("ACTIVE"));

        // 2nd checkout exhausts maxUses=2
        mockMvc.perform(post("/api/v1/payment-links/{code}/checkout", linkCode)
                        .header("Authorization", "Bearer " + analystJwt)
                        .header("Idempotency-Key", "pl-chk-second-" + UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"payerId\":\"customer-link-002\",\"paymentMethod\":\"CARD\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.paymentMethod").value("CARD"));

        mockMvc.perform(get("/api/v1/payment-links/{id}", linkId)
                        .header("X-API-Key", merchant1ApiKey))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.currentUses").value(2))
                .andExpect(jsonPath("$.status").value("EXHAUSTED"));

        // 3rd checkout rejected with 400 validation-error
        mockMvc.perform(post("/api/v1/payment-links/{code}/checkout", linkCode)
                        .header("X-API-Key", merchant1ApiKey)
                        .header("Idempotency-Key", "pl-chk-third-" + UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"payerId\":\"customer-link-003\",\"paymentMethod\":\"PIX\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/validation-error"));

        // 5. Expired link auto-marks EXPIRED on checkout attempt
        PaymentLink expiredSeed = paymentLinkRepository.saveAndFlush(new PaymentLink(
                UUID.randomUUID(),
                merchant1Id,
                "pl_expired01",
                "Link Expirado",
                null,
                5_000L,
                "BRL",
                List.of(PaymentMethod.PIX),
                10,
                Instant.now().minusSeconds(120)
        ));
        mockMvc.perform(post("/api/v1/payment-links/{code}/checkout", expiredSeed.getCode())
                        .header("X-API-Key", merchant1ApiKey)
                        .header("Idempotency-Key", "pl-chk-exp-" + UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"payerId\":\"customer-exp\",\"paymentMethod\":\"PIX\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/validation-error"));

        assertThat(paymentLinkRepository.findById(expiredSeed.getId()).orElseThrow().getStatus())
                .isEqualTo(PaymentLinkStatus.EXPIRED);

        // 6. Deactivate link + audit log + Prometheus metric
        MvcResult activeLinkRes = mockMvc.perform(post("/api/v1/payment-links")
                        .header("X-API-Key", merchant1ApiKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "title", "Link Para Desativar",
                                "amountCents", 7_500L,
                                "currency", "BRL",
                                "allowedMethods", List.of("PIX")
                        ))))
                .andExpect(status().isCreated())
                .andReturn();
        JsonNode activeLinkJson = objectMapper.readTree(activeLinkRes.getResponse().getContentAsString());
        UUID linkToDeactivateId = UUID.fromString(activeLinkJson.get("id").asText());
        String linkToDeactivateCode = activeLinkJson.get("code").asText();

        mockMvc.perform(patch("/api/v1/payment-links/{id}/deactivate", linkToDeactivateId)
                        .header("Authorization", "Bearer " + viewerJwt))
                .andExpect(status().isForbidden());

        mockMvc.perform(patch("/api/v1/payment-links/{id}/deactivate", linkToDeactivateId)
                        .header("X-API-Key", merchant2ApiKey))
                .andExpect(status().isForbidden());

        mockMvc.perform(patch("/api/v1/payment-links/{id}/deactivate", linkToDeactivateId)
                        .header("X-API-Key", merchant1ApiKey))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("DISABLED"));

        mockMvc.perform(post("/api/v1/payment-links/{code}/checkout", linkToDeactivateCode)
                        .header("X-API-Key", merchant1ApiKey)
                        .header("Idempotency-Key", "pl-chk-disabled-" + UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"payerId\":\"customer-disabled\",\"paymentMethod\":\"PIX\"}"))
                .andExpect(status().isBadRequest());

        List<String> actions = auditLogRepository.findAll().stream()
                .map(entry -> entry.getAction())
                .toList();
        assertThat(actions).contains("PAYMENT_LINK_CREATED", "PAYMENT_LINK_DEACTIVATED");

        mockMvc.perform(get("/actuator/prometheus"))
                .andExpect(status().isOk())
                .andExpect(res -> assertThat(res.getResponse().getContentAsString())
                        .contains("ledger_payment_link_checkouts_total"));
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
