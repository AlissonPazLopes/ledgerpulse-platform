package dev.ledgerpulse.core.payout;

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
        "spring.datasource.url=jdbc:h2:mem:ledgerpulse_payout_test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1;INIT=CREATE SCHEMA IF NOT EXISTS ledger_core"
})
class PayoutIntegrationTest {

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
    private JwtService jwtService;

    @Test
    void shouldExecutePixAndBankTransferPayoutsPreserveDoubleEntryReconciliationAndMetrics() throws Exception {
        UUID merchantId = UUID.randomUUID();
        String merchantApiKey = "lp_payout_merchant_" + UUID.randomUUID();
        merchantRepository.saveAndFlush(new Merchant(
                merchantId,
                "Payout Isolated Merchant",
                ApiKeyHasher.sha256Hex(merchantApiKey),
                250,
                MerchantStatus.ACTIVE
        ));

        Account merchantAccount = accountRepository.saveAndFlush(new Account(
                UUID.randomUUID(),
                merchantId,
                AccountType.MERCHANT,
                "Payout Merchant Main",
                "BRL",
                AccountStatus.ACTIVE
        ));
        Account recipientAccount = accountRepository.saveAndFlush(new Account(
                UUID.randomUUID(),
                merchantId,
                AccountType.RECIPIENT,
                "Payout Split Partner",
                "BRL",
                AccountStatus.ACTIVE
        ));

        // 1. Settle 15_000-cent payment with 20% (2000 bps) split -> fee=375, netMerchant=11625, recipient=3000
        mockMvc.perform(post("/api/v1/payments")
                        .header("X-API-Key", merchantApiKey)
                        .header("Idempotency-Key", "pay-for-payout-" + UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "payerId", "payer-payout-01",
                                "amountCents", 15_000L,
                                "currency", "BRL",
                                "paymentMethod", "CARD",
                                "description", "Payment funding payouts",
                                "splits", List.of(Map.of(
                                        "recipientAccountId", recipientAccount.getId().toString(),
                                        "splitType", "PERCENTAGE",
                                        "percentageBps", 2000
                                ))
                        ))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("SETTLED"));

        UserAccount admin = userAccountRepository.findByEmailIgnoreCase("admin@ledgerpulse.dev").orElseThrow();
        UserAccount analyst = userAccountRepository.findByEmailIgnoreCase("analyst@ledgerpulse.dev").orElseThrow();
        UserAccount viewer = userAccountRepository.findByEmailIgnoreCase("viewer@ledgerpulse.dev").orElseThrow();
        String adminJwt = jwtService.generateToken(admin);
        String analystJwt = jwtService.generateToken(analyst);
        String viewerJwt = jwtService.generateToken(viewer);

        // 2. Auth & RBAC rejections
        mockMvc.perform(post("/api/v1/payouts")
                        .header("Idempotency-Key", "unauth-payout")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isUnauthorized());

        String pixPayoutBody = objectMapper.writeValueAsString(Map.of(
                "accountId", recipientAccount.getId().toString(),
                "amountCents", 3_000L,
                "currency", "BRL",
                "payoutMethod", "PIX",
                "destinationKey", "partner@acmestore.com.br",
                "description", "Repasse PIX parceiro"
        ));

        mockMvc.perform(post("/api/v1/payouts")
                        .header("Authorization", "Bearer " + viewerJwt)
                        .header("Idempotency-Key", "viewer-blocked")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(pixPayoutBody))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/forbidden"));

        mockMvc.perform(post("/api/v1/payouts")
                        .header("X-API-Key", DevIdentitySeeder.DEV_MERCHANT_API_KEY)
                        .header("Idempotency-Key", "other-merchant-blocked")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(pixPayoutBody))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/forbidden"));

        // 3. Domain rejections: ESCROW account, BANK_TRANSFER <= 150, insufficient balance
        mockMvc.perform(post("/api/v1/payouts")
                        .header("Authorization", "Bearer " + analystJwt)
                        .header("Idempotency-Key", "escrow-rejected")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "accountId", DevIdentitySeeder.ESCROW_ACCOUNT_ID.toString(),
                                "amountCents", 1_000L,
                                "currency", "BRL",
                                "payoutMethod", "PIX",
                                "destinationKey", "escrow@ledgerpulse.dev"
                        ))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/validation-error"));

        mockMvc.perform(post("/api/v1/payouts")
                        .header("X-API-Key", merchantApiKey)
                        .header("Idempotency-Key", "ted-too-small")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "accountId", merchantAccount.getId().toString(),
                                "amountCents", 150L,
                                "currency", "BRL",
                                "payoutMethod", "BANK_TRANSFER",
                                "destinationKey", "001-1234-99999-0"
                        ))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/validation-error"));

        mockMvc.perform(post("/api/v1/payouts")
                        .header("X-API-Key", merchantApiKey)
                        .header("Idempotency-Key", "insufficient-balance")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "accountId", recipientAccount.getId().toString(),
                                "amountCents", 3_001L,
                                "currency", "BRL",
                                "payoutMethod", "PIX",
                                "destinationKey", "partner@acmestore.com.br"
                        ))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/validation-error"));

        // 4. PIX payout on RECIPIENT account (3000 cents, fee=0, net=3000)
        String pixKey = "payout-pix-" + UUID.randomUUID();
        MvcResult pixResult = mockMvc.perform(post("/api/v1/payouts")
                        .header("X-API-Key", merchantApiKey)
                        .header("Idempotency-Key", pixKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(pixPayoutBody))
                .andExpect(status().isCreated())
                .andExpect(header().doesNotExist("X-Idempotent-Replay"))
                .andExpect(jsonPath("$.accountId").value(recipientAccount.getId().toString()))
                .andExpect(jsonPath("$.accountType").value("RECIPIENT"))
                .andExpect(jsonPath("$.amountCents").value(3_000))
                .andExpect(jsonPath("$.payoutFeeCents").value(0))
                .andExpect(jsonPath("$.netPayoutCents").value(3_000))
                .andExpect(jsonPath("$.accountBalanceAfterCents").value(0))
                .andExpect(jsonPath("$.payoutMethod").value("PIX"))
                .andExpect(jsonPath("$.status").value("SETTLED"))
                .andReturn();

        JsonNode pixJson = objectMapper.readTree(pixResult.getResponse().getContentAsString());
        UUID pixPayoutId = UUID.fromString(pixJson.get("id").asText());
        UUID pixLedgerTxId = UUID.fromString(pixJson.get("ledgerTransactionId").asText());

        List<LedgerEntry> pixEntries = ledgerEntryRepository
                .findByLedgerTransactionIdOrderByDirectionDescCreatedAtAscIdAsc(pixLedgerTxId);
        assertThat(pixEntries).hasSize(2);
        assertThat(pixEntries.get(0).getDirection()).isEqualTo(EntryDirection.DEBIT);
        assertThat(pixEntries.get(0).getAmountCents()).isEqualTo(3_000L);
        assertThat(pixEntries.get(1).getDirection()).isEqualTo(EntryDirection.CREDIT);
        assertThat(pixEntries.get(1).getAmountCents()).isEqualTo(3_000L);

        // 5. Idempotent replay (even with RECIPIENT balance now at 0) -> 201 + X-Idempotent-Replay: true
        mockMvc.perform(post("/api/v1/payouts")
                        .header("X-API-Key", merchantApiKey)
                        .header("Idempotency-Key", pixKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(pixPayoutBody))
                .andExpect(status().isCreated())
                .andExpect(header().string("X-Idempotent-Replay", "true"))
                .andExpect(jsonPath("$.id").value(pixPayoutId.toString()));

        // 6. Conflicting payload on same Idempotency-Key -> 409 idempotency-conflict
        mockMvc.perform(post("/api/v1/payouts")
                        .header("X-API-Key", merchantApiKey)
                        .header("Idempotency-Key", pixKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "accountId", recipientAccount.getId().toString(),
                                "amountCents", 1_500L,
                                "currency", "BRL",
                                "payoutMethod", "PIX",
                                "destinationKey", "partner@acmestore.com.br"
                        ))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.type").value("https://ledgerpulse.dev/errors/idempotency-conflict"));

        // 7. BANK_TRANSFER payout on MERCHANT account (5000 cents -> fee=150, net=4850, 3 legs in Ledger)
        MvcResult bankResult = mockMvc.perform(post("/api/v1/payouts")
                        .header("Authorization", "Bearer " + analystJwt)
                        .header("Idempotency-Key", "payout-bank-" + UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "accountId", merchantAccount.getId().toString(),
                                "amountCents", 5_000L,
                                "currency", "BRL",
                                "payoutMethod", "BANK_TRANSFER",
                                "destinationKey", "341-0001-998877-6",
                                "description", "TED diario merchant"
                        ))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.accountId").value(merchantAccount.getId().toString()))
                .andExpect(jsonPath("$.accountType").value("MERCHANT"))
                .andExpect(jsonPath("$.amountCents").value(5_000))
                .andExpect(jsonPath("$.payoutFeeCents").value(150))
                .andExpect(jsonPath("$.netPayoutCents").value(4_850))
                .andExpect(jsonPath("$.accountBalanceAfterCents").value(6_625))
                .andExpect(jsonPath("$.payoutMethod").value("BANK_TRANSFER"))
                .andExpect(jsonPath("$.status").value("SETTLED"))
                .andReturn();

        JsonNode bankJson = objectMapper.readTree(bankResult.getResponse().getContentAsString());
        UUID bankPayoutId = UUID.fromString(bankJson.get("id").asText());
        UUID bankLedgerTxId = UUID.fromString(bankJson.get("ledgerTransactionId").asText());

        List<LedgerEntry> bankEntries = ledgerEntryRepository
                .findByLedgerTransactionIdOrderByDirectionDescCreatedAtAscIdAsc(bankLedgerTxId);
        assertThat(bankEntries).hasSize(3);
        long debits = bankEntries.stream().filter(e -> e.getDirection() == EntryDirection.DEBIT).mapToLong(LedgerEntry::getAmountCents).sum();
        long credits = bankEntries.stream().filter(e -> e.getDirection() == EntryDirection.CREDIT).mapToLong(LedgerEntry::getAmountCents).sum();
        assertThat(debits).isEqualTo(5_000L);
        assertThat(credits).isEqualTo(5_000L);

        // Verify balances & @Version updated properly
        Account refreshedMerchant = accountRepository.findById(merchantAccount.getId()).orElseThrow();
        Account refreshedRecipient = accountRepository.findById(recipientAccount.getId()).orElseThrow();
        Account refreshedFee = accountRepository.findById(DevIdentitySeeder.PLATFORM_FEE_ACCOUNT_ID).orElseThrow();
        Account refreshedEscrow = accountRepository.findById(DevIdentitySeeder.ESCROW_ACCOUNT_ID).orElseThrow();

        assertThat(refreshedMerchant.getAvailableBalanceCents()).isEqualTo(6_625L);
        assertThat(refreshedMerchant.getVersion()).isGreaterThanOrEqualTo(2L);
        assertThat(refreshedRecipient.getAvailableBalanceCents()).isZero();
        assertThat(refreshedFee.getAvailableBalanceCents()).isEqualTo(525L);
        assertThat(refreshedEscrow.getAvailableBalanceCents()).isEqualTo(-7_150L);

        // Outbox events emitted for both payouts
        List<OutboxEvent> pixOutbox = outboxEventRepository.findByAggregateTypeAndAggregateIdOrderByCreatedAtAsc("PAYOUT", pixPayoutId);
        List<OutboxEvent> bankOutbox = outboxEventRepository.findByAggregateTypeAndAggregateIdOrderByCreatedAtAsc("PAYOUT", bankPayoutId);
        assertThat(pixOutbox).hasSize(1);
        assertThat(pixOutbox.getFirst().getEventType()).isEqualTo("payout.settled");
        assertThat(bankOutbox).hasSize(1);
        assertThat(bankOutbox.getFirst().getEventType()).isEqualTo("payout.settled");

        // 8. GET /api/v1/payouts & /api/v1/payouts/{id} ownership + listing
        mockMvc.perform(get("/api/v1/payouts/" + pixPayoutId)
                        .header("X-API-Key", DevIdentitySeeder.DEV_MERCHANT_API_KEY))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/payouts")
                        .header("X-API-Key", DevIdentitySeeder.DEV_MERCHANT_API_KEY)
                        .param("merchantId", merchantId.toString()))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/payouts")
                        .header("X-API-Key", merchantApiKey))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(2))
                .andExpect(jsonPath("$.items[0].id").value(bankPayoutId.toString()))
                .andExpect(jsonPath("$.items[0].accountBalanceAfterCents").value(6_625))
                .andExpect(jsonPath("$.items[1].id").value(pixPayoutId.toString()))
                .andExpect(jsonPath("$.items[1].accountBalanceAfterCents").value(0));

        mockMvc.perform(get("/api/v1/payouts/" + bankPayoutId)
                        .header("X-API-Key", merchantApiKey))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(bankPayoutId.toString()))
                .andExpect(jsonPath("$.accountBalanceAfterCents").value(6_625));

        // 9. Reconciliation after payouts must remain BALANCED
        mockMvc.perform(post("/api/v1/reconciliation/run")
                        .header("Authorization", "Bearer " + adminJwt))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("BALANCED"))
                .andExpect(jsonPath("$.divergentAccountsCount").value(0))
                .andExpect(jsonPath("$.unbalancedTransactionsCount").value(0))
                .andExpect(jsonPath("$.discrepancyCents").value(0));

        // 10. Prometheus counter ledger_payouts_total exposed
        String prometheusBody = mockMvc.perform(get("/actuator/prometheus"))
                .andExpect(status().isOk())
                .andReturn()
                .getResponse()
                .getContentAsString();

        assertThat(prometheusBody).contains("ledger_payouts_total");
    }
}
