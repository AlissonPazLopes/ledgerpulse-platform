package dev.ledgerpulse.core.payout.service;

import dev.ledgerpulse.core.idempotency.IdempotencyService;
import dev.ledgerpulse.core.ledger.domain.Account;
import dev.ledgerpulse.core.ledger.domain.AccountStatus;
import dev.ledgerpulse.core.ledger.domain.AccountType;
import dev.ledgerpulse.core.ledger.domain.EntryDirection;
import dev.ledgerpulse.core.ledger.domain.LedgerEntry;
import dev.ledgerpulse.core.ledger.domain.LedgerReferenceType;
import dev.ledgerpulse.core.ledger.domain.LedgerTransaction;
import dev.ledgerpulse.core.ledger.repository.AccountRepository;
import dev.ledgerpulse.core.ledger.repository.LedgerEntryRepository;
import dev.ledgerpulse.core.ledger.service.LedgerPostingCommand;
import dev.ledgerpulse.core.ledger.service.LedgerService;
import dev.ledgerpulse.core.observability.LedgerCoreMetrics;
import dev.ledgerpulse.core.outbox.OutboxService;
import dev.ledgerpulse.core.payout.api.CreatePayoutRequest;
import dev.ledgerpulse.core.payout.api.PayoutResponse;
import dev.ledgerpulse.core.payout.domain.Payout;
import dev.ledgerpulse.core.payout.domain.PayoutMethod;
import dev.ledgerpulse.core.payout.domain.PayoutStatus;
import dev.ledgerpulse.core.payout.repository.PayoutRepository;
import dev.ledgerpulse.core.security.AuthenticatedMerchant;
import dev.ledgerpulse.core.web.DomainValidationException;
import dev.ledgerpulse.core.web.PageResponse;
import dev.ledgerpulse.core.web.ResourceNotFoundException;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
public class PayoutService {

    public static final long BANK_TRANSFER_FEE_CENTS = 150L;

    private final PayoutRepository payoutRepository;
    private final AccountRepository accountRepository;
    private final LedgerEntryRepository ledgerEntryRepository;
    private final LedgerService ledgerService;
    private final OutboxService outboxService;
    private final IdempotencyService idempotencyService;
    private final TransactionTemplate transactionTemplate;
    private final LedgerCoreMetrics metrics;

    public PayoutService(
            PayoutRepository payoutRepository,
            AccountRepository accountRepository,
            LedgerEntryRepository ledgerEntryRepository,
            LedgerService ledgerService,
            OutboxService outboxService,
            IdempotencyService idempotencyService,
            TransactionTemplate transactionTemplate,
            LedgerCoreMetrics metrics
    ) {
        this.payoutRepository = payoutRepository;
        this.accountRepository = accountRepository;
        this.ledgerEntryRepository = ledgerEntryRepository;
        this.ledgerService = ledgerService;
        this.outboxService = outboxService;
        this.idempotencyService = idempotencyService;
        this.transactionTemplate = transactionTemplate;
        this.metrics = metrics;
    }

    public IdempotencyService.IdempotencyExecution<PayoutResponse> createPayout(
            CreatePayoutRequest request,
            String idempotencyKey,
            String correlationId,
            Authentication authentication
    ) {
        if (!StringUtils.hasText(idempotencyKey) || idempotencyKey.trim().length() > 128) {
            throw new DomainValidationException("Header Idempotency-Key é obrigatório e deve ter entre 1 e 128 caracteres.");
        }
        String trimmedDestinationKey = request.destinationKey() == null ? "" : request.destinationKey().trim();
        if (trimmedDestinationKey.length() < 3 || trimmedDestinationKey.length() > 160) {
            throw new DomainValidationException("destinationKey deve ter entre 3 e 160 caracteres úteis.");
        }
        String trimmedDescription = StringUtils.hasText(request.description()) ? request.description().trim() : null;
        if (trimmedDescription != null && trimmedDescription.length() > 255) {
            throw new DomainValidationException("description deve ter no máximo 255 caracteres.");
        }
        if (!"BRL".equals(request.currency())) {
            throw new DomainValidationException("Moeda não suportada: apenas BRL é aceita no v1.");
        }

        Account lookupAccount = accountRepository.findById(request.accountId())
                .orElseThrow(() -> new ResourceNotFoundException("Conta não encontrada: " + request.accountId()));

        if (authentication != null && authentication.getPrincipal() instanceof AuthenticatedMerchant merchant) {
            if (lookupAccount.getMerchantId() == null || !merchant.id().equals(lookupAccount.getMerchantId())) {
                throw new AccessDeniedException("Merchant autenticado não tem acesso a conta de outro merchant.");
            }
        }

        if (lookupAccount.getAccountType() != AccountType.MERCHANT
                && lookupAccount.getAccountType() != AccountType.RECIPIENT) {
            throw new DomainValidationException(
                    "Saque permitido apenas em contas MERCHANT ou RECIPIENT (tipo atual: "
                            + lookupAccount.getAccountType() + ")."
            );
        }

        CreatePayoutRequest canonicalRequest = new CreatePayoutRequest(
                lookupAccount.getId(),
                request.amountCents(),
                request.currency(),
                request.payoutMethod(),
                trimmedDestinationKey,
                trimmedDescription
        );

        return idempotencyService.executeScoped(
                "payout:" + lookupAccount.getId(),
                lookupAccount.getMerchantId(),
                idempotencyKey,
                canonicalRequest,
                201,
                PayoutResponse.class,
                () -> transactionTemplate.execute(status ->
                        executePayoutTransaction(canonicalRequest, idempotencyKey.trim(), correlationId)
                )
        );
    }

    @Transactional(readOnly = true)
    public PageResponse<PayoutResponse> listPayouts(
            UUID accountId,
            UUID merchantId,
            PayoutMethod payoutMethod,
            int page,
            int size,
            Authentication authentication
    ) {
        UUID effectiveMerchantId = merchantId;
        if (authentication != null && authentication.getPrincipal() instanceof AuthenticatedMerchant merchant) {
            if (merchantId != null && !merchantId.equals(merchant.id())) {
                throw new AccessDeniedException("Merchant autenticado não pode consultar payouts de outro merchant.");
            }
            effectiveMerchantId = merchant.id();
        }

        UUID filterMerchantId = effectiveMerchantId;
        Specification<Payout> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (accountId != null) {
                predicates.add(cb.equal(root.get("accountId"), accountId));
            }
            if (filterMerchantId != null) {
                predicates.add(cb.equal(root.get("merchantId"), filterMerchantId));
            }
            if (payoutMethod != null) {
                predicates.add(cb.equal(root.get("payoutMethod"), payoutMethod));
            }
            return cb.and(predicates.toArray(Predicate[]::new));
        };

        var pageable = PageRequest.of(page, size, Sort.by(Sort.Direction.DESC, "createdAt").and(Sort.by("id")));
        Page<Payout> result = payoutRepository.findAll(spec, pageable);
        List<Payout> payouts = result.getContent();
        if (payouts.isEmpty()) {
            return PageResponse.from(result, p -> toResponse(p, null, 0L));
        }

        Set<UUID> accountIds = payouts.stream().map(Payout::getAccountId).collect(Collectors.toSet());
        Map<UUID, Account> accountsById = accountRepository.findAllById(accountIds).stream()
                .collect(Collectors.toMap(Account::getId, Function.identity()));

        List<UUID> txIds = payouts.stream().map(Payout::getLedgerTransactionId).toList();
        Map<TxAccountKey, Long> balanceAfterByTxAccount = new HashMap<>();
        for (LedgerEntry entry : ledgerEntryRepository.findByLedgerTransactionIdInOrderByDirectionDescCreatedAtAscIdAsc(txIds)) {
            if (entry.getDirection() == EntryDirection.DEBIT) {
                balanceAfterByTxAccount.put(
                        new TxAccountKey(entry.getLedgerTransactionId(), entry.getAccountId()),
                        entry.getBalanceAfterCents()
                );
            }
        }

        return PageResponse.from(result, payout -> {
            Account account = accountsById.get(payout.getAccountId());
            long balanceAfter = balanceAfterByTxAccount.getOrDefault(
                    new TxAccountKey(payout.getLedgerTransactionId(), payout.getAccountId()),
                    account != null ? account.getAvailableBalanceCents() : 0L
            );
            return toResponse(payout, account, balanceAfter);
        });
    }

    @Transactional(readOnly = true)
    public PayoutResponse getPayoutById(UUID payoutId, Authentication authentication) {
        Payout payout = payoutRepository.findById(payoutId)
                .orElseThrow(() -> new ResourceNotFoundException("Payout não encontrado: " + payoutId));

        if (authentication != null && authentication.getPrincipal() instanceof AuthenticatedMerchant merchant
                && !payout.getMerchantId().equals(merchant.id())) {
            throw new AccessDeniedException("Merchant autenticado não tem acesso a payout de outro merchant.");
        }

        Account account = accountRepository.findById(payout.getAccountId())
                .orElseThrow(() -> new ResourceNotFoundException("Conta não encontrada: " + payout.getAccountId()));

        long balanceAfter = ledgerEntryRepository
                .findByLedgerTransactionIdOrderByDirectionDescCreatedAtAscIdAsc(payout.getLedgerTransactionId())
                .stream()
                .filter(e -> e.getAccountId().equals(payout.getAccountId()) && e.getDirection() == EntryDirection.DEBIT)
                .mapToLong(LedgerEntry::getBalanceAfterCents)
                .findFirst()
                .orElse(account.getAvailableBalanceCents());

        return toResponse(payout, account, balanceAfter);
    }

    private PayoutResponse executePayoutTransaction(
            CreatePayoutRequest request,
            String idempotencyKey,
            String correlationId
    ) {
        Account account = accountRepository.findById(request.accountId())
                .orElseThrow(() -> new ResourceNotFoundException("Conta não encontrada: " + request.accountId()));

        if (account.getAccountType() != AccountType.MERCHANT && account.getAccountType() != AccountType.RECIPIENT) {
            throw new DomainValidationException(
                    "Saque permitido apenas em contas MERCHANT ou RECIPIENT (tipo atual: "
                            + account.getAccountType() + ")."
            );
        }
        if (!account.isActive()) {
            throw new DomainValidationException("Conta " + account.getId() + " não está ACTIVE.");
        }
        if (!request.currency().equals(account.getCurrency())) {
            throw new DomainValidationException("Moeda incompatível na conta " + account.getId());
        }

        long amountCents = request.amountCents();
        long payoutFeeCents = calculateFeeCents(request.payoutMethod(), amountCents);
        long netPayoutCents = Math.subtractExact(amountCents, payoutFeeCents);

        if (amountCents > account.getAvailableBalanceCents()) {
            throw new DomainValidationException(
                    "Saldo insuficiente na conta " + account.getId()
                            + " (disponível: " + account.getAvailableBalanceCents()
                            + ", solicitado: " + amountCents + ")."
            );
        }

        Account escrowAccount = accountRepository
                .findFirstByAccountTypeAndStatusOrderByCreatedAtAsc(AccountType.ESCROW, AccountStatus.ACTIVE)
                .orElseThrow(() -> new ResourceNotFoundException("Conta sistêmica ESCROW ativa não encontrada."));
        Account platformFeeAccount = accountRepository
                .findFirstByAccountTypeAndStatusOrderByCreatedAtAsc(AccountType.PLATFORM_FEE, AccountStatus.ACTIVE)
                .orElseThrow(() -> new ResourceNotFoundException("Conta sistêmica PLATFORM_FEE ativa não encontrada."));

        UUID payoutId = UUID.randomUUID();
        List<LedgerPostingCommand.LedgerLeg> legs = new ArrayList<>(3);
        legs.add(new LedgerPostingCommand.LedgerLeg(account.getId(), EntryDirection.DEBIT, amountCents));
        if (payoutFeeCents > 0L) {
            legs.add(new LedgerPostingCommand.LedgerLeg(platformFeeAccount.getId(), EntryDirection.CREDIT, payoutFeeCents));
        }
        legs.add(new LedgerPostingCommand.LedgerLeg(escrowAccount.getId(), EntryDirection.CREDIT, netPayoutCents));

        String ledgerDescription = request.description() != null
                ? "Saque " + request.payoutMethod().name() + ": " + request.description()
                : "Saque " + request.payoutMethod().name() + " para " + request.destinationKey();

        LedgerTransaction ledgerTx = ledgerService.postTransaction(new LedgerPostingCommand(
                LedgerReferenceType.MERCHANT_PAYOUT,
                payoutId,
                ledgerDescription,
                request.currency(),
                correlationId,
                legs
        ));

        Account updatedAccount = accountRepository.findById(account.getId())
                .orElseThrow(() -> new ResourceNotFoundException("Conta não encontrada: " + account.getId()));

        Payout savedPayout = payoutRepository.saveAndFlush(new Payout(
                payoutId,
                updatedAccount.getMerchantId(),
                updatedAccount.getId(),
                ledgerTx.getId(),
                amountCents,
                payoutFeeCents,
                netPayoutCents,
                request.currency(),
                request.payoutMethod(),
                request.destinationKey(),
                request.description(),
                PayoutStatus.SETTLED,
                idempotencyKey,
                correlationId
        ));

        recordPayoutOutboxEvent(savedPayout, correlationId);
        metrics.recordPayoutProcessed(savedPayout.getPayoutMethod(), savedPayout.getStatus());

        return toResponse(savedPayout, updatedAccount, updatedAccount.getAvailableBalanceCents());
    }

    private long calculateFeeCents(PayoutMethod method, long amountCents) {
        if (method == PayoutMethod.PIX) {
            if (amountCents <= 0L) {
                throw new DomainValidationException("amountCents deve ser maior que zero para saque PIX.");
            }
            return 0L;
        }
        if (method == PayoutMethod.BANK_TRANSFER) {
            if (amountCents <= BANK_TRANSFER_FEE_CENTS) {
                throw new DomainValidationException(
                        "Para saque BANK_TRANSFER, amountCents deve ser estritamente maior que a tarifa de 150 centavos."
                );
            }
            return BANK_TRANSFER_FEE_CENTS;
        }
        throw new DomainValidationException("Método de payout não suportado: " + method);
    }

    private void recordPayoutOutboxEvent(Payout payout, String correlationId) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("payoutId", payout.getId());
        payload.put("accountId", payout.getAccountId());
        payload.put("ledgerTransactionId", payout.getLedgerTransactionId());
        payload.put("amountCents", payout.getAmountCents());
        payload.put("payoutFeeCents", payout.getPayoutFeeCents());
        payload.put("netPayoutCents", payout.getNetPayoutCents());
        payload.put("currency", payout.getCurrency());
        payload.put("payoutMethod", payout.getPayoutMethod().name());
        payload.put("status", payout.getStatus().name());

        outboxService.recordEvent(
                "PAYOUT",
                payout.getId(),
                payout.getMerchantId(),
                "payout.settled",
                correlationId,
                payload
        );
    }

    private PayoutResponse toResponse(Payout payout, Account account, long balanceAfterCents) {
        return new PayoutResponse(
                payout.getId(),
                payout.getMerchantId(),
                payout.getAccountId(),
                account != null ? account.getAccountType() : null,
                account != null ? account.getHolderName() : null,
                payout.getLedgerTransactionId(),
                payout.getAmountCents(),
                payout.getPayoutFeeCents(),
                payout.getNetPayoutCents(),
                balanceAfterCents,
                payout.getCurrency(),
                payout.getPayoutMethod(),
                payout.getDestinationKey(),
                payout.getDescription(),
                payout.getStatus(),
                payout.getIdempotencyKey(),
                payout.getCorrelationId(),
                payout.getCreatedAt()
        );
    }

    private record TxAccountKey(UUID ledgerTransactionId, UUID accountId) {
    }
}
