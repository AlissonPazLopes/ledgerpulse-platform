package dev.ledgerpulse.core.transfer;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import dev.ledgerpulse.core.auth.domain.Merchant;
import dev.ledgerpulse.core.auth.domain.MerchantStatus;
import dev.ledgerpulse.core.auth.repository.MerchantRepository;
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

import java.nio.charset.StandardCharsets;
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
        "spring.datasource.url=jdbc:h2:mem:ledgerpulse_transfer_statement_test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1;INIT=CREATE SCHEMA IF NOT EXISTS ledger_core"
})
class InternalTransferAndStatementIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private MerchantRepository merchantRepository;

    @Autowired
    private AccountRepository accountRepository;

    @Autowired
    private LedgerEntryRepository ledgerEntryRepository;

    @Autowired
    private OutboxEventRepository outboxEventRepository;

    @Autowired
    private ReconciliationService reconciliationService;

    @Test
    void shouldExecuteInternalTransferExportCsvStatementReconcileAndEmitMetrics() throws Exception {
        UUID merchantId = UUID.randomUUID();
        String merchantApiKey = "lp_transfer_merchant_" + UUID.randomUUID();
        merchantRepository.saveAndFlush(new Merchant(
                merchantId,
                "Transfer Isolated Merchant",
                ApiKeyHasher.sha256Hex(merchantApiKey),
                250,
                MerchantStatus.ACTIVE
        ));

        Account sourceMerchantAccount = accountRepository.saveAndFlush(new Account(
                UUID.randomUUID(),
                merchantId,
                AccountType.MERCHANT,
                "Transfer Source Main",
                "BRL",
                AccountStatus.ACTIVE
        ));
        Account destRecipientAccount = accountRepository.saveAndFlush(new Account(
                UUID.randomUUID(),
                merchantId,
                AccountType.RECIPIENT,
                "Transfer Partner Alpha",
                "BRL",
                AccountStatus.ACTIVE
        ));
        Account escrowAccount = accountRepository
                .findFirstByAccountTypeAndStatusOrderByCreatedAtAsc(AccountType.ESCROW, AccountStatus.ACTIVE)
                .orElseThrow();

        // Real logins for initiated_by FK against ledger_core.users
        String analystJwt = loginAndGetToken("analyst@ledgerpulse.dev", "LedgerPulse@2026");
        String viewerJwt = loginAndGetToken("viewer@ledgerpulse.dev", "LedgerPulse@2026");

        // 1. Settle 10_000-cent payment with commas & quotes in description to verify RFC 4180 CSV escaping
        mockMvc.perform(post("/api/v1/payments")
                        .header("X-API-Key", merchantApiKey)
                        .header("Idempotency-Key", "pay-transfer-" + UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "payerId", "payer-transfer-01",
                                "amountCents", 10_000L,
                                "currency", "BRL",
                                "paymentMethod", "CARD",
                                "description", "Pedido \"VIP\", lote 01"
                        ))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("SETTLED"));

        // 2. RBAC & Validation checks
        String validTransferKey = "xfer-key-" + UUID.randomUUID();
        String validTransferBody = objectMapper.writeValueAsString(Map.of(
                "sourceAccountId", sourceMerchantAccount.getId().toString(),
                "destinationAccountId", destRecipientAccount.getId().toString(),
                "amountCents", 2_500L,
                "currency", "BRL",
                "description", "Repasse interno operacional"
        ));

        mockMvc.perform(post("/api/v1/transfers")
                        .header("Idempotency-Key", "unauth-xfer")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validTransferBody))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(post("/api/v1/transfers")
                        .header("Authorization", "Bearer " + viewerJwt)
                        .header("Idempotency-Key", "viewer-xfer-blocked")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validTransferBody))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/transfers")
                        .header("X-API-Key", merchantApiKey)
                        .header("Idempotency-Key", "merchant-xfer-blocked")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validTransferBody))
                .andExpect(status().isForbidden());

        // Same source & destination -> 400
        mockMvc.perform(post("/api/v1/transfers")
                        .header("Authorization", "Bearer " + analystJwt)
                        .header("Idempotency-Key", "same-account-xfer")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "sourceAccountId", sourceMerchantAccount.getId().toString(),
                                "destinationAccountId", sourceMerchantAccount.getId().toString(),
                                "amountCents", 500L,
                                "currency", "BRL"
                        ))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/validation-error"));

        // Systemic ESCROW destination -> 400
        mockMvc.perform(post("/api/v1/transfers")
                        .header("Authorization", "Bearer " + analystJwt)
                        .header("Idempotency-Key", "escrow-account-xfer")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "sourceAccountId", sourceMerchantAccount.getId().toString(),
                                "destinationAccountId", escrowAccount.getId().toString(),
                                "amountCents", 500L,
                                "currency", "BRL"
                        ))))
                .andExpect(status().isBadRequest());

        // Insufficient source balance (available is 9_750) -> 400
        mockMvc.perform(post("/api/v1/transfers")
                        .header("Authorization", "Bearer " + analystJwt)
                        .header("Idempotency-Key", "insuff-xfer")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "sourceAccountId", sourceMerchantAccount.getId().toString(),
                                "destinationAccountId", destRecipientAccount.getId().toString(),
                                "amountCents", 10_000L,
                                "currency", "BRL"
                        ))))
                .andExpect(status().isBadRequest());

        // Non-existent account -> 404
        mockMvc.perform(post("/api/v1/transfers")
                        .header("Authorization", "Bearer " + analystJwt)
                        .header("Idempotency-Key", "missing-account-xfer")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "sourceAccountId", sourceMerchantAccount.getId().toString(),
                                "destinationAccountId", UUID.randomUUID().toString(),
                                "amountCents", 500L,
                                "currency", "BRL"
                        ))))
                .andExpect(status().isNotFound());

        // 3. Valid internal transfer (9_750 - 2_500 = 7_250)
        MvcResult transferResult = mockMvc.perform(post("/api/v1/transfers")
                        .header("Authorization", "Bearer " + analystJwt)
                        .header("Idempotency-Key", validTransferKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validTransferBody))
                .andExpect(status().isCreated())
                .andExpect(header().doesNotExist("X-Idempotent-Replay"))
                .andExpect(jsonPath("$.sourceAccountId").value(sourceMerchantAccount.getId().toString()))
                .andExpect(jsonPath("$.sourceAccountType").value("MERCHANT"))
                .andExpect(jsonPath("$.destinationAccountId").value(destRecipientAccount.getId().toString()))
                .andExpect(jsonPath("$.destinationAccountType").value("RECIPIENT"))
                .andExpect(jsonPath("$.amountCents").value(2_500))
                .andExpect(jsonPath("$.sourceBalanceAfterCents").value(7_250))
                .andExpect(jsonPath("$.destinationBalanceAfterCents").value(2_500))
                .andExpect(jsonPath("$.initiatedBy").value("11111111-1111-4111-8111-111111111112"))
                .andReturn();

        JsonNode transferJson = objectMapper.readTree(transferResult.getResponse().getContentAsString());
        UUID transferId = UUID.fromString(transferJson.get("id").asText());
        UUID transferTxId = UUID.fromString(transferJson.get("ledgerTransactionId").asText());

        // Double-entry verification
        List<LedgerEntry> entries = ledgerEntryRepository.findByLedgerTransactionIdOrderByDirectionDescCreatedAtAscIdAsc(transferTxId);
        assertThat(entries).hasSize(2);
        assertThat(entries.get(0).getDirection()).isEqualTo(EntryDirection.DEBIT);
        assertThat(entries.get(0).getAmountCents()).isEqualTo(2_500L);
        assertThat(entries.get(1).getDirection()).isEqualTo(EntryDirection.CREDIT);
        assertThat(entries.get(1).getAmountCents()).isEqualTo(2_500L);

        // Idempotent replay & conflict
        mockMvc.perform(post("/api/v1/transfers")
                        .header("Authorization", "Bearer " + analystJwt)
                        .header("Idempotency-Key", validTransferKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validTransferBody))
                .andExpect(status().isCreated())
                .andExpect(header().string("X-Idempotent-Replay", "true"))
                .andExpect(jsonPath("$.id").value(transferId.toString()));

        mockMvc.perform(post("/api/v1/transfers")
                        .header("Authorization", "Bearer " + analystJwt)
                        .header("Idempotency-Key", validTransferKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "sourceAccountId", sourceMerchantAccount.getId().toString(),
                                "destinationAccountId", destRecipientAccount.getId().toString(),
                                "amountCents", 1_000L,
                                "currency", "BRL"
                        ))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/idempotency-conflict"));

        // 4. List & detail transfers
        mockMvc.perform(get("/api/v1/transfers")
                        .header("Authorization", "Bearer " + viewerJwt)
                        .param("accountId", destRecipientAccount.getId().toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.items[0].id").value(transferId.toString()));

        mockMvc.perform(get("/api/v1/transfers/{transferId}", transferId)
                        .header("Authorization", "Bearer " + viewerJwt))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.sourceBalanceAfterCents").value(7_250))
                .andExpect(jsonPath("$.destinationBalanceAfterCents").value(2_500));

        // 5. CSV statement export with RFC 4180 escaping & chronological order
        mockMvc.perform(get("/api/v1/accounts/{id}/statement.csv", UUID.randomUUID())
                        .header("Authorization", "Bearer " + viewerJwt))
                .andExpect(status().isNotFound());

        MvcResult csvResult = mockMvc.perform(get("/api/v1/accounts/{id}/statement.csv", sourceMerchantAccount.getId())
                        .header("Authorization", "Bearer " + viewerJwt))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Type", org.hamcrest.Matchers.startsWith("text/csv")))
                .andExpect(header().string("Content-Disposition",
                        "attachment; filename=\"account-statement-" + sourceMerchantAccount.getId() + ".csv\""))
                .andReturn();

        String csvBody = csvResult.getResponse().getContentAsString(StandardCharsets.UTF_8);
        String[] lines = csvBody.split("\n");
        assertThat(lines).hasSize(3);
        assertThat(lines[0]).isEqualTo(
                "entryId,transactionId,createdAt,referenceType,referenceId,direction,amountCents,balanceAfterCents,currency,description,correlationId"
        );
        assertThat(lines[1]).contains(
                "PAYMENT_SETTLEMENT",
                "CREDIT",
                "9750",
                "\"Liquidação: Pedido \"\"VIP\"\", lote 01\""
        );
        assertThat(lines[2]).contains("INTERNAL_TRANSFER", "DEBIT", "2500", "7250", "Repasse interno operacional");

        // 6. Outbox event, reconciliation BALANCED & metrics
        List<OutboxEvent> outboxEvents = outboxEventRepository
                .findByAggregateTypeAndAggregateIdOrderByCreatedAtAsc("TRANSFER", transferId);
        assertThat(outboxEvents).extracting(OutboxEvent::getEventType)
                .containsExactly("transfer.completed");

        var recon = reconciliationService.runReconciliation(ReconciliationTrigger.MANUAL, "corr-transfer-recon");
        assertThat(recon.status()).isEqualTo(ReconciliationStatus.BALANCED);
        assertThat(recon.discrepancyCents()).isZero();

        mockMvc.perform(get("/actuator/prometheus"))
                .andExpect(status().isOk())
                .andExpect(res -> {
                    String body = res.getResponse().getContentAsString();
                    assertThat(body).contains("ledger_transfers_total");
                    assertThat(body).contains("sourceType=\"MERCHANT\"");
                    assertThat(body).contains("destinationType=\"RECIPIENT\"");
                });
    }

    private String loginAndGetToken(String email, String password) throws Exception {
        MvcResult result = mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("email", email, "password", password))))
                .andExpect(status().isOk())
                .andReturn();
        return objectMapper.readTree(result.getResponse().getContentAsString()).get("accessToken").asText();
    }
}
