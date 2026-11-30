package dev.ledgerpulse.core.transfer.service;

import dev.ledgerpulse.core.idempotency.IdempotencyService;
import dev.ledgerpulse.core.ledger.domain.Account;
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
import dev.ledgerpulse.core.security.AuthenticatedOperator;
import dev.ledgerpulse.core.transfer.api.CreateInternalTransferRequest;
import dev.ledgerpulse.core.transfer.api.InternalTransferResponse;
import dev.ledgerpulse.core.transfer.domain.InternalTransfer;
import dev.ledgerpulse.core.transfer.repository.InternalTransferRepository;
import dev.ledgerpulse.core.web.DomainValidationException;
import dev.ledgerpulse.core.web.PageResponse;
import dev.ledgerpulse.core.web.ResourceNotFoundException;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.util.StringUtils;

import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
public class InternalTransferService {

    private final InternalTransferRepository transferRepository;
    private final AccountRepository accountRepository;
    private final LedgerEntryRepository ledgerEntryRepository;
    private final LedgerService ledgerService;
    private final OutboxService outboxService;
    private final IdempotencyService idempotencyService;
    private final TransactionTemplate transactionTemplate;
    private final LedgerCoreMetrics metrics;

    public InternalTransferService(
            InternalTransferRepository transferRepository,
            AccountRepository accountRepository,
            LedgerEntryRepository ledgerEntryRepository,
            LedgerService ledgerService,
            OutboxService outboxService,
            IdempotencyService idempotencyService,
            TransactionTemplate transactionTemplate,
            LedgerCoreMetrics metrics
    ) {
        this.transferRepository = transferRepository;
        this.accountRepository = accountRepository;
        this.ledgerEntryRepository = ledgerEntryRepository;
        this.ledgerService = ledgerService;
        this.outboxService = outboxService;
        this.idempotencyService = idempotencyService;
        this.transactionTemplate = transactionTemplate;
        this.metrics = metrics;
    }

    public IdempotencyService.IdempotencyExecution<InternalTransferResponse> createTransfer(
            CreateInternalTransferRequest request,
            String idempotencyKey,
            String correlationId,
            Authentication authentication
    ) {
        if (!StringUtils.hasText(idempotencyKey) || idempotencyKey.trim().length() > 128) {
            throw new DomainValidationException("Header Idempotency-Key é obrigatório e deve ter entre 1 e 128 caracteres.");
        }
        UUID initiatedBy = (authentication != null && authentication.getPrincipal() instanceof AuthenticatedOperator op)
                ? op.id()
                : null;
        if (initiatedBy == null) {
            throw new DomainValidationException("Operador JWT autenticado é obrigatório para iniciar transferência interna.");
        }
        if (!"BRL".equals(request.currency())) {
            throw new DomainValidationException("Moeda não suportada: apenas BRL é aceita no v1.");
        }
        String trimmedDescription = StringUtils.hasText(request.description())
                ? request.description().trim()
                : null;
        if (trimmedDescription != null && trimmedDescription.length() > 255) {
            throw new DomainValidationException("description deve ter no máximo 255 caracteres.");
        }
        if (request.sourceAccountId().equals(request.destinationAccountId())) {
            throw new DomainValidationException("sourceAccountId e destinationAccountId devem ser contas distintas.");
        }

        Account sourceAccount = accountRepository.findById(request.sourceAccountId())
                .orElseThrow(() -> new ResourceNotFoundException("Conta origem não encontrada: " + request.sourceAccountId()));
        Account destinationAccount = accountRepository.findById(request.destinationAccountId())
                .orElseThrow(() -> new ResourceNotFoundException("Conta destino não encontrada: " + request.destinationAccountId()));

        validateEligibleAccount(sourceAccount, "origem");
        validateEligibleAccount(destinationAccount, "destino");

        CreateInternalTransferRequest canonicalRequest = new CreateInternalTransferRequest(
                sourceAccount.getId(),
                destinationAccount.getId(),
                request.amountCents(),
                request.currency(),
                trimmedDescription
        );

        return idempotencyService.executeScoped(
                "transfer:" + sourceAccount.getId(),
                sourceAccount.getMerchantId(),
                idempotencyKey,
                canonicalRequest,
                201,
                InternalTransferResponse.class,
                () -> transactionTemplate.execute(status -> executeTransferTransaction(
                        canonicalRequest,
                        initiatedBy,
                        idempotencyKey.trim(),
                        correlationId
                ))
        );
    }

    @Transactional(readOnly = true)
    public PageResponse<InternalTransferResponse> listTransfers(UUID accountId, int page, int size) {
        Specification<InternalTransfer> spec = (root, query, cb) -> {
            if (accountId == null) {
                return cb.conjunction();
            }
            Predicate asSource = cb.equal(root.get("sourceAccountId"), accountId);
            Predicate asDest = cb.equal(root.get("destinationAccountId"), accountId);
            return cb.or(asSource, asDest);
        };

        var pageable = PageRequest.of(page, size, Sort.by(Sort.Direction.DESC, "createdAt").and(Sort.by("id")));
        Page<InternalTransfer> result = transferRepository.findAll(spec, pageable);
        List<InternalTransfer> transfers = result.getContent();
        if (transfers.isEmpty()) {
            return PageResponse.from(result, t -> toResponse(t, null, null, 0L, 0L));
        }

        Set<UUID> accountIds = new HashSet<>();
        for (InternalTransfer transfer : transfers) {
            accountIds.add(transfer.getSourceAccountId());
            accountIds.add(transfer.getDestinationAccountId());
        }
        Map<UUID, Account> accountsById = accountRepository.findAllById(accountIds).stream()
                .collect(Collectors.toMap(Account::getId, Function.identity()));

        List<UUID> txIds = transfers.stream().map(InternalTransfer::getLedgerTransactionId).toList();
        Map<TxAccountKey, Long> balanceAfterMap = new HashMap<>();
        for (LedgerEntry entry : ledgerEntryRepository.findByLedgerTransactionIdInOrderByDirectionDescCreatedAtAscIdAsc(txIds)) {
            balanceAfterMap.put(
                    new TxAccountKey(entry.getLedgerTransactionId(), entry.getAccountId(), entry.getDirection()),
                    entry.getBalanceAfterCents()
            );
        }

        return PageResponse.from(result, transfer -> {
            Account source = accountsById.get(transfer.getSourceAccountId());
            Account dest = accountsById.get(transfer.getDestinationAccountId());
            long sourceAfter = balanceAfterMap.getOrDefault(
                    new TxAccountKey(transfer.getLedgerTransactionId(), transfer.getSourceAccountId(), EntryDirection.DEBIT),
                    source != null ? source.getAvailableBalanceCents() : 0L
            );
            long destAfter = balanceAfterMap.getOrDefault(
                    new TxAccountKey(transfer.getLedgerTransactionId(), transfer.getDestinationAccountId(), EntryDirection.CREDIT),
                    dest != null ? dest.getAvailableBalanceCents() : 0L
            );
            return toResponse(transfer, source, dest, sourceAfter, destAfter);
        });
    }

    @Transactional(readOnly = true)
    public InternalTransferResponse getTransferById(UUID transferId) {
        InternalTransfer transfer = transferRepository.findById(transferId)
                .orElseThrow(() -> new ResourceNotFoundException("Transferência interna não encontrada: " + transferId));

        Account source = accountRepository.findById(transfer.getSourceAccountId())
                .orElseThrow(() -> new ResourceNotFoundException("Conta origem não encontrada: " + transfer.getSourceAccountId()));
        Account dest = accountRepository.findById(transfer.getDestinationAccountId())
                .orElseThrow(() -> new ResourceNotFoundException("Conta destino não encontrada: " + transfer.getDestinationAccountId()));

        List<LedgerEntry> entries = ledgerEntryRepository
                .findByLedgerTransactionIdOrderByDirectionDescCreatedAtAscIdAsc(transfer.getLedgerTransactionId());
        long sourceAfter = entries.stream()
                .filter(e -> e.getAccountId().equals(source.getId()) && e.getDirection() == EntryDirection.DEBIT)
                .mapToLong(LedgerEntry::getBalanceAfterCents)
                .findFirst()
                .orElse(source.getAvailableBalanceCents());
        long destAfter = entries.stream()
                .filter(e -> e.getAccountId().equals(dest.getId()) && e.getDirection() == EntryDirection.CREDIT)
                .mapToLong(LedgerEntry::getBalanceAfterCents)
                .findFirst()
                .orElse(dest.getAvailableBalanceCents());

        return toResponse(transfer, source, dest, sourceAfter, destAfter);
    }

    private InternalTransferResponse executeTransferTransaction(
            CreateInternalTransferRequest request,
            UUID initiatedBy,
            String idempotencyKey,
            String correlationId
    ) {
        Account sourceAccount = accountRepository.findById(request.sourceAccountId())
                .orElseThrow(() -> new ResourceNotFoundException("Conta origem não encontrada: " + request.sourceAccountId()));
        Account destinationAccount = accountRepository.findById(request.destinationAccountId())
                .orElseThrow(() -> new ResourceNotFoundException("Conta destino não encontrada: " + request.destinationAccountId()));

        validateEligibleAccount(sourceAccount, "origem");
        validateEligibleAccount(destinationAccount, "destino");

        if (sourceAccount.getAvailableBalanceCents() < request.amountCents()) {
            throw new DomainValidationException(
                    "Saldo insuficiente na conta origem " + sourceAccount.getId()
                            + " (disponível: " + sourceAccount.getAvailableBalanceCents()
                            + ", solicitado: " + request.amountCents() + ")."
            );
        }

        UUID transferId = UUID.randomUUID();
        String ledgerDescription = request.description() != null
                ? request.description()
                : "Transferência interna " + sourceAccount.getAccountType() + " -> " + destinationAccount.getAccountType();

        LedgerTransaction ledgerTx = ledgerService.postTransaction(new LedgerPostingCommand(
                LedgerReferenceType.INTERNAL_TRANSFER,
                transferId,
                ledgerDescription,
                request.currency(),
                correlationId,
                List.of(
                        new LedgerPostingCommand.LedgerLeg(sourceAccount.getId(), EntryDirection.DEBIT, request.amountCents()),
                        new LedgerPostingCommand.LedgerLeg(destinationAccount.getId(), EntryDirection.CREDIT, request.amountCents())
                )
        ));

        Account updatedSource = accountRepository.findById(sourceAccount.getId())
                .orElseThrow(() -> new ResourceNotFoundException("Conta origem não encontrada: " + sourceAccount.getId()));
        Account updatedDest = accountRepository.findById(destinationAccount.getId())
                .orElseThrow(() -> new ResourceNotFoundException("Conta destino não encontrada: " + destinationAccount.getId()));

        InternalTransfer saved = transferRepository.saveAndFlush(new InternalTransfer(
                transferId,
                updatedSource.getId(),
                updatedDest.getId(),
                ledgerTx.getId(),
                request.amountCents(),
                request.currency(),
                request.description(),
                initiatedBy,
                idempotencyKey,
                correlationId
        ));

        recordTransferOutboxEvent(saved, updatedSource, updatedDest, correlationId);
        metrics.recordTransferCompleted(updatedSource.getAccountType(), updatedDest.getAccountType());

        return toResponse(
                saved,
                updatedSource,
                updatedDest,
                updatedSource.getAvailableBalanceCents(),
                updatedDest.getAvailableBalanceCents()
        );
    }

    private void validateEligibleAccount(Account account, String label) {
        if (account.getAccountType() != AccountType.MERCHANT && account.getAccountType() != AccountType.RECIPIENT) {
            throw new DomainValidationException(
                    "Transferência interna permitida apenas entre contas MERCHANT ou RECIPIENT (conta "
                            + label + " é " + account.getAccountType() + ")."
            );
        }
        if (!account.isActive()) {
            throw new DomainValidationException(
                    "Conta " + label + " (" + account.getId() + ") não está ACTIVE."
            );
        }
        if (!"BRL".equals(account.getCurrency())) {
            throw new DomainValidationException(
                    "Moeda incompatível na conta " + label + " (" + account.getId() + ")."
            );
        }
        if (account.getMerchantId() == null) {
            throw new DomainValidationException(
                    "Conta " + label + " (" + account.getId() + ") não possui merchantId associado."
            );
        }
    }

    private void recordTransferOutboxEvent(
            InternalTransfer transfer,
            Account sourceAccount,
            Account destinationAccount,
            String correlationId
    ) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("transferId", transfer.getId());
        payload.put("sourceAccountId", transfer.getSourceAccountId());
        payload.put("destinationAccountId", transfer.getDestinationAccountId());
        payload.put("sourceAccountType", sourceAccount.getAccountType().name());
        payload.put("destinationAccountType", destinationAccount.getAccountType().name());
        payload.put("ledgerTransactionId", transfer.getLedgerTransactionId());
        payload.put("amountCents", transfer.getAmountCents());
        payload.put("currency", transfer.getCurrency());
        payload.put("initiatedBy", transfer.getInitiatedBy());

        outboxService.recordEvent(
                "TRANSFER",
                transfer.getId(),
                sourceAccount.getMerchantId(),
                "transfer.completed",
                correlationId,
                payload
        );
    }

    private InternalTransferResponse toResponse(
            InternalTransfer transfer,
            Account source,
            Account dest,
            long sourceBalanceAfterCents,
            long destinationBalanceAfterCents
    ) {
        return new InternalTransferResponse(
                transfer.getId(),
                transfer.getSourceAccountId(),
                source != null ? source.getAccountType() : null,
                source != null ? source.getHolderName() : null,
                transfer.getDestinationAccountId(),
                dest != null ? dest.getAccountType() : null,
                dest != null ? dest.getHolderName() : null,
                transfer.getLedgerTransactionId(),
                transfer.getAmountCents(),
                sourceBalanceAfterCents,
                destinationBalanceAfterCents,
                transfer.getCurrency(),
                transfer.getDescription(),
                transfer.getInitiatedBy(),
                transfer.getIdempotencyKey(),
                transfer.getCorrelationId(),
                transfer.getCreatedAt()
        );
    }

    private record TxAccountKey(UUID ledgerTransactionId, UUID accountId, EntryDirection direction) {
    }
}
