package dev.ledgerpulse.core.ledger.service;

import dev.ledgerpulse.core.audit.service.OperatorAuditService;
import dev.ledgerpulse.core.auth.repository.MerchantRepository;
import dev.ledgerpulse.core.ledger.api.AccountResponse;
import dev.ledgerpulse.core.ledger.api.CreateAccountRequest;
import dev.ledgerpulse.core.ledger.api.UpdateAccountStatusRequest;
import dev.ledgerpulse.core.ledger.domain.Account;
import dev.ledgerpulse.core.ledger.domain.AccountStatus;
import dev.ledgerpulse.core.ledger.domain.AccountType;
import dev.ledgerpulse.core.ledger.domain.LedgerEntry;
import dev.ledgerpulse.core.ledger.domain.LedgerTransaction;
import dev.ledgerpulse.core.ledger.repository.AccountRepository;
import dev.ledgerpulse.core.ledger.repository.LedgerEntryRepository;
import dev.ledgerpulse.core.ledger.repository.LedgerTransactionRepository;
import dev.ledgerpulse.core.observability.LedgerCoreMetrics;
import dev.ledgerpulse.core.outbox.OutboxEventEnvelope;
import dev.ledgerpulse.core.outbox.OutboxService;
import dev.ledgerpulse.core.stream.DomainStreamEvent;
import dev.ledgerpulse.core.web.DomainValidationException;
import dev.ledgerpulse.core.web.PageResponse;
import dev.ledgerpulse.core.web.ResourceNotFoundException;
import jakarta.persistence.criteria.Predicate;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
public class AccountService {

    private static final String CSV_HEADER =
            "entryId,transactionId,createdAt,referenceType,referenceId,direction,amountCents,balanceAfterCents,currency,description,correlationId";

    private final AccountRepository accountRepository;
    private final MerchantRepository merchantRepository;
    private final LedgerEntryRepository ledgerEntryRepository;
    private final LedgerTransactionRepository ledgerTransactionRepository;
    private final OperatorAuditService operatorAuditService;
    private final ApplicationEventPublisher eventPublisher;
    private final LedgerCoreMetrics metrics;

    public AccountService(
            AccountRepository accountRepository,
            MerchantRepository merchantRepository,
            LedgerEntryRepository ledgerEntryRepository,
            LedgerTransactionRepository ledgerTransactionRepository,
            OperatorAuditService operatorAuditService,
            ApplicationEventPublisher eventPublisher,
            LedgerCoreMetrics metrics
    ) {
        this.accountRepository = accountRepository;
        this.merchantRepository = merchantRepository;
        this.ledgerEntryRepository = ledgerEntryRepository;
        this.ledgerTransactionRepository = ledgerTransactionRepository;
        this.operatorAuditService = operatorAuditService;
        this.eventPublisher = eventPublisher;
        this.metrics = metrics;
    }

    @Transactional
    public AccountResponse createAccount(CreateAccountRequest request) {
        if ((request.accountType() == AccountType.MERCHANT || request.accountType() == AccountType.RECIPIENT)
                && request.merchantId() == null) {
            throw new DomainValidationException("merchantId é obrigatório para contas MERCHANT e RECIPIENT.");
        }
        if (request.merchantId() != null && !merchantRepository.existsById(request.merchantId())) {
            throw new ResourceNotFoundException("Merchant não encontrado: " + request.merchantId());
        }

        Account account = new Account(
                UUID.randomUUID(),
                request.merchantId(),
                request.accountType(),
                request.holderName().trim(),
                request.currency(),
                AccountStatus.ACTIVE
        );
        Account saved = accountRepository.saveAndFlush(account);
        return AccountResponse.from(saved);
    }

    @Transactional(readOnly = true)
    public PageResponse<AccountResponse> listAccounts(
            AccountType accountType,
            UUID merchantId,
            int page,
            int size
    ) {
        Specification<Account> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (accountType != null) {
                predicates.add(cb.equal(root.get("accountType"), accountType));
            }
            if (merchantId != null) {
                predicates.add(cb.equal(root.get("merchantId"), merchantId));
            }
            return cb.and(predicates.toArray(Predicate[]::new));
        };

        var pageable = PageRequest.of(page, size, Sort.by(Sort.Direction.DESC, "createdAt").and(Sort.by("id")));
        return PageResponse.from(accountRepository.findAll(spec, pageable), AccountResponse::from);
    }

    @Transactional(readOnly = true)
    public AccountResponse getAccount(UUID id) {
        return accountRepository.findById(id)
                .map(AccountResponse::from)
                .orElseThrow(() -> new ResourceNotFoundException("Conta não encontrada: " + id));
    }

    @Transactional
    public AccountResponse updateAccountStatus(
            UUID id,
            UpdateAccountStatusRequest request,
            String correlationId
    ) {
        Account account = accountRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Conta não encontrada: " + id));

        if (account.getAccountType() == AccountType.ESCROW || account.getAccountType() == AccountType.PLATFORM_FEE) {
            throw new DomainValidationException(
                    "Contas sistêmicas (" + account.getAccountType() + ") não podem ter status alterado."
            );
        }

        String trimmedReason = StringUtils.hasText(request.reason()) ? request.reason().trim() : null;
        if (trimmedReason != null && trimmedReason.length() > 255) {
            throw new DomainValidationException("reason deve ter no máximo 255 caracteres.");
        }

        AccountStatus previousStatus = account.getStatus();
        account.updateStatus(request.status());
        Account saved = accountRepository.saveAndFlush(account);

        String effectiveCorrelationId = StringUtils.hasText(correlationId)
                ? correlationId.trim()
                : UUID.randomUUID().toString();

        Map<String, Object> details = new LinkedHashMap<>();
        details.put("previousStatus", previousStatus.name());
        details.put("newStatus", saved.getStatus().name());
        details.put("accountType", saved.getAccountType().name());
        details.put("holderName", saved.getHolderName());
        if (trimmedReason != null) {
            details.put("reason", trimmedReason);
        }

        operatorAuditService.recordAction(
                "ACCOUNT_STATUS_CHANGED",
                "ACCOUNT",
                saved.getId(),
                details,
                effectiveCorrelationId
        );

        Map<String, Object> ssePayload = new LinkedHashMap<>();
        ssePayload.put("accountId", saved.getId());
        ssePayload.put("merchantId", saved.getMerchantId());
        ssePayload.put("accountType", saved.getAccountType().name());
        ssePayload.put("holderName", saved.getHolderName());
        ssePayload.put("previousStatus", previousStatus.name());
        ssePayload.put("status", saved.getStatus().name());
        if (trimmedReason != null) {
            ssePayload.put("reason", trimmedReason);
        }

        OutboxEventEnvelope envelope = new OutboxEventEnvelope(
                UUID.randomUUID(),
                "account.status_changed",
                OutboxService.SCHEMA_VERSION,
                saved.getUpdatedAt() != null ? saved.getUpdatedAt() : Instant.now(),
                effectiveCorrelationId,
                saved.getMerchantId(),
                ssePayload
        );
        eventPublisher.publishEvent(new DomainStreamEvent(envelope));
        metrics.recordAccountStatusChange(saved.getStatus());

        return AccountResponse.from(saved);
    }

    @Transactional(readOnly = true)
    public String exportAccountStatementCsv(UUID accountId) {
        Account account = accountRepository.findById(accountId)
                .orElseThrow(() -> new ResourceNotFoundException("Conta não encontrada: " + accountId));

        List<LedgerEntry> entries = ledgerEntryRepository.findByAccountIdOrderByCreatedAtAscIdAsc(account.getId());
        StringBuilder csv = new StringBuilder(CSV_HEADER).append('\n');
        if (entries.isEmpty()) {
            return csv.toString();
        }

        Set<UUID> txIds = entries.stream()
                .map(LedgerEntry::getLedgerTransactionId)
                .collect(Collectors.toSet());
        Map<UUID, LedgerTransaction> txById = ledgerTransactionRepository.findAllById(txIds).stream()
                .collect(Collectors.toMap(LedgerTransaction::getId, Function.identity()));

        for (LedgerEntry entry : entries) {
            LedgerTransaction tx = txById.get(entry.getLedgerTransactionId());
            if (tx == null) {
                throw new IllegalStateException(
                        "Transação contábil não encontrada para entry " + entry.getId()
                );
            }
            csv.append(entry.getId()).append(',')
                    .append(entry.getLedgerTransactionId()).append(',')
                    .append(entry.getCreatedAt()).append(',')
                    .append(tx.getReferenceType().name()).append(',')
                    .append(tx.getReferenceId()).append(',')
                    .append(entry.getDirection().name()).append(',')
                    .append(entry.getAmountCents()).append(',')
                    .append(entry.getBalanceAfterCents()).append(',')
                    .append(escapeCsv(tx.getCurrency())).append(',')
                    .append(escapeCsv(tx.getDescription())).append(',')
                    .append(escapeCsv(tx.getCorrelationId())).append('\n');
        }
        return csv.toString();
    }

    private static String escapeCsv(String value) {
        if (value == null) {
            return "";
        }
        boolean mustQuote = value.indexOf(',') >= 0
                || value.indexOf('"') >= 0
                || value.indexOf('\n') >= 0
                || value.indexOf('\r') >= 0;
        if (!mustQuote) {
            return value;
        }
        return '"' + value.replace("\"", "\"\"") + '"';
    }
}
