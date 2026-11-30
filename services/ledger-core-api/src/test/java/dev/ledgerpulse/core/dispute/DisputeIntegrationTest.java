package dev.ledgerpulse.core.dispute;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import dev.ledgerpulse.core.auth.domain.Merchant;
import dev.ledgerpulse.core.auth.domain.MerchantStatus;
import dev.ledgerpulse.core.auth.domain.UserAccount;
import dev.ledgerpulse.core.auth.repository.MerchantRepository;
import dev.ledgerpulse.core.auth.repository.UserAccountRepository;
import dev.ledgerpulse.core.auth.service.DevIdentitySeeder;
import dev.ledgerpulse.core.ledger.domain.Account;
import dev.ledgerpulse.core.ledger.domain.AccountStatus;
import dev.ledgerpulse.core.ledger.domain.AccountType;
import dev.ledgerpulse.core.ledger.domain.EntryDirection;
import dev.ledgerpulse.core.ledger.domain.LedgerEntry;
import dev.ledgerpulse.core.ledger.repository.AccountRepository;
import dev.ledgerpulse.core.ledger.repository.LedgerEntryRepository;
import dev.ledgerpulse.core.outbox.OutboxEvent;
import dev.ledgerpulse.core.outbox.OutboxEventRepository;
import dev.ledgerpulse.core.reconciliation.domain.ReconciliationStatus;
import dev.ledgerpulse.core.reconciliation.domain.ReconciliationTrigger;
import dev.ledgerpulse.core.reconciliation.service.ReconciliationService;
import dev.ledgerpulse.core.security.ApiKeyHasher;
import dev.ledgerpulse.core.security.JwtService;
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

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@AutoConfigureObservability
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:h2:mem:ledgerpulse_dispute_test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1;INIT=CREATE SCHEMA IF NOT EXISTS ledger_core"
})
class DisputeIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private MerchantRepository merchantRepository;

    @Autowired
    private AccountRepository accountRepository;

    @Autowired
    private UserAccountRepository userAccountRepository;

    @Autowired
    private LedgerEntryRepository ledgerEntryRepository;

    @Autowired
    private OutboxEventRepository outboxEventRepository;

    @Autowired
    private ReconciliationService reconciliationService;

    @Autowired
    private JwtService jwtService;

    @Test
    void shouldOpenAndResolveDisputesWithDoubleEntryIdempotencyReconciliationAndMetrics() throws Exception {
        UUID merchantId = UUID.randomUUID();
        String merchantApiKey = "lp_dispute_merchant_" + UUID.randomUUID();
        merchantRepository.saveAndFlush(new Merchant(
                merchantId,
                "Dispute Isolated Merchant",
                ApiKeyHasher.sha256Hex(merchantApiKey),
                250,
                MerchantStatus.ACTIVE
        ));

        Account merchantAccount = accountRepository.saveAndFlush(new Account(
                UUID.randomUUID(),
                merchantId,
                AccountType.MERCHANT,
                "Dispute Merchant Main",
                "BRL",
                AccountStatus.ACTIVE
        ));

        // 1. Settle 10_000-cent payment -> fee=250, netMerchant=9_750
        MvcResult paymentResult = mockMvc.perform(post("/api/v1/payments")
                        .header("X-API-Key", merchantApiKey)
                        .header("Idempotency-Key", "pay-dispute-" + UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "payerId", "payer-dispute-01",
                                "amountCents", 10_000L,
                                "currency", "BRL",
                                "paymentMethod", "CARD",
                                "description", "Pedido sujeito a chargeback"
                        ))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("SETTLED"))
                .andReturn();

        UUID paymentId = UUID.fromString(
                objectMapper.readTree(paymentResult.getResponse().getContentAsString()).get("id").asText()
        );

        UserAccount admin = userAccountRepository.findByEmailIgnoreCase("admin@ledgerpulse.dev").orElseThrow();
        UserAccount analyst = userAccountRepository.findByEmailIgnoreCase("analyst@ledgerpulse.dev").orElseThrow();
        UserAccount viewer = userAccountRepository.findByEmailIgnoreCase("viewer@ledgerpulse.dev").orElseThrow();
        String adminJwt = jwtService.generateToken(admin);
        String analystJwt = jwtService.generateToken(analyst);
        String viewerJwt = jwtService.generateToken(viewer);

        // 2. Open dispute (4_000 cents) via X-API-Key + verify idempotency & conflict
        String dispute1Key = "disp-open-1-" + UUID.randomUUID();
        String dispute1Body = objectMapper.writeValueAsString(Map.of(
                "paymentId", paymentId.toString(),
                "amountCents", 4_000L,
                "reasonCode", "FRAUDULENT",
                "reasonDescription", "Portador contestou compra via app do banco"
        ));

        mockMvc.perform(post("/api/v1/disputes")
                        .header("Authorization", "Bearer " + viewerJwt)
                        .header("Idempotency-Key", "viewer-dispute-blocked")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(dispute1Body))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/disputes")
                        .header("X-API-Key", DevIdentitySeeder.DEV_MERCHANT_API_KEY)
                        .header("Idempotency-Key", "other-merchant-dispute-blocked")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(dispute1Body))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/forbidden"));

        MvcResult dispute1Result = mockMvc.perform(post("/api/v1/disputes")
                        .header("X-API-Key", merchantApiKey)
                        .header("Idempotency-Key", dispute1Key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(dispute1Body))
                .andExpect(status().isCreated())
                .andExpect(header().doesNotExist("X-Idempotent-Replay"))
                .andExpect(jsonPath("$.merchantId").value(merchantId.toString()))
                .andExpect(jsonPath("$.paymentId").value(paymentId.toString()))
                .andExpect(jsonPath("$.accountId").value(merchantAccount.getId().toString()))
                .andExpect(jsonPath("$.amountCents").value(4_000))
                .andExpect(jsonPath("$.disputeFeeCents").value(0))
                .andExpect(jsonPath("$.reasonCode").value("FRAUDULENT"))
                .andExpect(jsonPath("$.status").value("OPEN"))
                .andReturn();

        JsonNode dispute1Json = objectMapper.readTree(dispute1Result.getResponse().getContentAsString());
        UUID dispute1Id = UUID.fromString(dispute1Json.get("id").asText());
        UUID holdTx1Id = UUID.fromString(dispute1Json.get("holdLedgerTransactionId").asText());

        // Verify DISPUTE_HOLD double entry
        List<LedgerEntry> hold1Entries = ledgerEntryRepository.findByLedgerTransactionIdOrderByDirectionDescCreatedAtAscIdAsc(holdTx1Id);
        assertThat(hold1Entries).hasSize(2);
        assertThat(hold1Entries.get(0).getDirection()).isEqualTo(EntryDirection.DEBIT);
        assertThat(hold1Entries.get(0).getAccountId()).isEqualTo(merchantAccount.getId());
        assertThat(hold1Entries.get(0).getAmountCents()).isEqualTo(4_000L);
        assertThat(hold1Entries.get(1).getDirection()).isEqualTo(EntryDirection.CREDIT);
        assertThat(hold1Entries.get(1).getAmountCents()).isEqualTo(4_000L);

        Account afterHold1 = accountRepository.findById(merchantAccount.getId()).orElseThrow();
        assertThat(afterHold1.getAvailableBalanceCents()).isEqualTo(5_750L);

        // Idempotent replay -> 201 + X-Idempotent-Replay: true
        mockMvc.perform(post("/api/v1/disputes")
                        .header("X-API-Key", merchantApiKey)
                        .header("Idempotency-Key", dispute1Key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(dispute1Body))
                .andExpect(status().isCreated())
                .andExpect(header().string("X-Idempotent-Replay", "true"))
                .andExpect(jsonPath("$.id").value(dispute1Id.toString()));

        // Idempotency conflict -> 409
        mockMvc.perform(post("/api/v1/disputes")
                        .header("X-API-Key", merchantApiKey)
                        .header("Idempotency-Key", dispute1Key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "paymentId", paymentId.toString(),
                                "amountCents", 3_000L,
                                "reasonCode", "FRAUDULENT"
                        ))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/idempotency-conflict"));

        // Excess of disputable amount (10_000 - 4_000 = 6_000 max) -> 400
        mockMvc.perform(post("/api/v1/disputes")
                        .header("X-API-Key", merchantApiKey)
                        .header("Idempotency-Key", "disp-excess-" + UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "paymentId", paymentId.toString(),
                                "amountCents", 6_100L,
                                "reasonCode", "DUPLICATE"
                        ))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/validation-error"));

        // Insufficient merchant balance (available 5_750, max disputable 6_000, request 5_900) -> 400
        mockMvc.perform(post("/api/v1/disputes")
                        .header("X-API-Key", merchantApiKey)
                        .header("Idempotency-Key", "disp-insuff-" + UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "paymentId", paymentId.toString(),
                                "amountCents", 5_900L,
                                "reasonCode", "UNRECOGNIZED"
                        ))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/validation-error"));

        // 3. MERCHANT cannot resolve disputes (403)
        mockMvc.perform(post("/api/v1/disputes/{disputeId}/resolve", dispute1Id)
                        .header("X-API-Key", merchantApiKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "outcome", "WON",
                                "resolutionNotes", "Merchant tentou resolver"
                        ))))
                .andExpect(status().isForbidden());

        // 4. Resolve dispute 1 as WON -> DISPUTE_RELEASE restores 4_000
        mockMvc.perform(post("/api/v1/disputes/{disputeId}/resolve", dispute1Id)
                        .header("Authorization", "Bearer " + analystJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "outcome", "WON",
                                "resolutionNotes", "Comprovante assinado e tracking confirmado",
                                "applyDisputeFee", false
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("WON"))
                .andExpect(jsonPath("$.disputeFeeCents").value(0))
                .andExpect(jsonPath("$.resolutionLedgerTransactionId").isNotEmpty())
                .andExpect(jsonPath("$.resolvedBy").value(analyst.getId().toString()))
                .andExpect(jsonPath("$.resolvedAt").isNotEmpty());

        Account afterWon = accountRepository.findById(merchantAccount.getId()).orElseThrow();
        assertThat(afterWon.getAvailableBalanceCents()).isEqualTo(9_750L);

        // Double resolution -> 409 invalid-payment-state
        mockMvc.perform(post("/api/v1/disputes/{disputeId}/resolve", dispute1Id)
                        .header("Authorization", "Bearer " + adminJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "outcome", "LOST",
                                "resolutionNotes", "Tentativa duplicada"
                        ))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/invalid-payment-state"));

        // 5. Open dispute 2 (5_000 cents) and resolve as LOST with applyDisputeFee=true (1_500 cents)
        MvcResult dispute2Result = mockMvc.perform(post("/api/v1/disputes")
                        .header("X-API-Key", merchantApiKey)
                        .header("Idempotency-Key", "disp-open-2-" + UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "paymentId", paymentId.toString(),
                                "amountCents", 5_000L,
                                "reasonCode", "PRODUCT_NOT_RECEIVED",
                                "reasonDescription", "Cliente alegou nao recebimento"
                        ))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("OPEN"))
                .andReturn();

        UUID dispute2Id = UUID.fromString(
                objectMapper.readTree(dispute2Result.getResponse().getContentAsString()).get("id").asText()
        );

        MvcResult resolve2Result = mockMvc.perform(post("/api/v1/disputes/{disputeId}/resolve", dispute2Id)
                        .header("Authorization", "Bearer " + adminJwt)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "outcome", "LOST",
                                "resolutionNotes", "Evidencia de entrega nao apresentada no prazo",
                                "applyDisputeFee", true
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("LOST"))
                .andExpect(jsonPath("$.disputeFeeCents").value(1_500))
                .andExpect(jsonPath("$.resolutionLedgerTransactionId").isNotEmpty())
                .andExpect(jsonPath("$.resolvedBy").value(admin.getId().toString()))
                .andReturn();

        UUID feeTxId = UUID.fromString(
                objectMapper.readTree(resolve2Result.getResponse().getContentAsString())
                        .get("resolutionLedgerTransactionId")
                        .asText()
        );
        List<LedgerEntry> feeEntries = ledgerEntryRepository.findByLedgerTransactionIdOrderByDirectionDescCreatedAtAscIdAsc(feeTxId);
        assertThat(feeEntries).hasSize(2);
        assertThat(feeEntries.get(0).getDirection()).isEqualTo(EntryDirection.DEBIT);
        assertThat(feeEntries.get(0).getAmountCents()).isEqualTo(1_500L);
        assertThat(feeEntries.get(1).getDirection()).isEqualTo(EntryDirection.CREDIT);
        assertThat(feeEntries.get(1).getAmountCents()).isEqualTo(1_500L);

        // Balance = 9_750 - 5_000 (LOST principal in ESCROW) - 1_500 (DISPUTE_FEE) = 3_250
        Account afterLostWithFee = accountRepository.findById(merchantAccount.getId()).orElseThrow();
        assertThat(afterLostWithFee.getAvailableBalanceCents()).isEqualTo(3_250L);

        // 6. Query endpoints & cross-merchant check
        mockMvc.perform(get("/api/v1/disputes")
                        .header("X-API-Key", merchantApiKey)
                        .param("paymentId", paymentId.toString())
                        .param("status", "LOST"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.items[0].id").value(dispute2Id.toString()));

        mockMvc.perform(get("/api/v1/disputes/{disputeId}", dispute2Id)
                        .header("X-API-Key", merchantApiKey))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.disputeFeeCents").value(1_500));

        mockMvc.perform(get("/api/v1/disputes/{disputeId}", dispute2Id)
                        .header("X-API-Key", DevIdentitySeeder.DEV_MERCHANT_API_KEY))
                .andExpect(status().isForbidden());

        // 7. Outbox events & Reconciliation BALANCED & Prometheus metric
        List<OutboxEvent> dispute1Events = outboxEventRepository
                .findByAggregateTypeAndAggregateIdOrderByCreatedAtAsc("DISPUTE", dispute1Id);
        assertThat(dispute1Events).extracting(OutboxEvent::getEventType)
                .containsExactly("dispute.opened", "dispute.resolved");

        List<OutboxEvent> dispute2Events = outboxEventRepository
                .findByAggregateTypeAndAggregateIdOrderByCreatedAtAsc("DISPUTE", dispute2Id);
        assertThat(dispute2Events).extracting(OutboxEvent::getEventType)
                .containsExactly("dispute.opened", "dispute.resolved");

        var reconReport = reconciliationService.runReconciliation(ReconciliationTrigger.MANUAL, "corr-dispute-recon");
        assertThat(reconReport.status()).isEqualTo(ReconciliationStatus.BALANCED);
        assertThat(reconReport.discrepancyCents()).isZero();

        mockMvc.perform(get("/actuator/prometheus"))
                .andExpect(status().isOk())
                .andExpect(result -> {
                    String body = result.getResponse().getContentAsString();
                    assertThat(body).contains("ledger_disputes_total");
                    assertThat(body).contains("action=\"opened\"");
                    assertThat(body).contains("action=\"won\"");
                    assertThat(body).contains("action=\"lost\"");
                });
    }
}
