package dev.ledgerpulse.core.dispute.service;

import dev.ledgerpulse.core.dispute.api.CreateDisputeRequest;
import dev.ledgerpulse.core.dispute.api.DisputeResponse;
import dev.ledgerpulse.core.dispute.api.ResolveDisputeRequest;
import dev.ledgerpulse.core.dispute.domain.Dispute;
import dev.ledgerpulse.core.dispute.domain.DisputeOutcome;
import dev.ledgerpulse.core.dispute.domain.DisputeReasonCode;
import dev.ledgerpulse.core.dispute.domain.DisputeStatus;
import dev.ledgerpulse.core.dispute.repository.DisputeRepository;
import dev.ledgerpulse.core.idempotency.IdempotencyService;
import dev.ledgerpulse.core.ledger.domain.Account;
import dev.ledgerpulse.core.ledger.domain.AccountStatus;
import dev.ledgerpulse.core.ledger.domain.AccountType;
import dev.ledgerpulse.core.ledger.domain.EntryDirection;
import dev.ledgerpulse.core.ledger.domain.LedgerReferenceType;
import dev.ledgerpulse.core.ledger.domain.LedgerTransaction;
import dev.ledgerpulse.core.ledger.repository.AccountRepository;
import dev.ledgerpulse.core.ledger.service.LedgerPostingCommand;
import dev.ledgerpulse.core.ledger.service.LedgerService;
import dev.ledgerpulse.core.observability.LedgerCoreMetrics;
import dev.ledgerpulse.core.outbox.OutboxService;
import dev.ledgerpulse.core.payment.domain.Payment;
import dev.ledgerpulse.core.payment.domain.PaymentStatus;
import dev.ledgerpulse.core.payment.repository.PaymentRepository;
import dev.ledgerpulse.core.refund.domain.PaymentRefund;
import dev.ledgerpulse.core.refund.repository.PaymentRefundRepository;
import dev.ledgerpulse.core.security.AuthenticatedMerchant;
import dev.ledgerpulse.core.security.AuthenticatedOperator;
import dev.ledgerpulse.core.web.DomainValidationException;
import dev.ledgerpulse.core.web.InvalidPaymentStateException;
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

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
public class DisputeService {

    public static final long DISPUTE_FEE_CENTS = 1_500L;

    private final DisputeRepository disputeRepository;
    private final PaymentRepository paymentRepository;
    private final PaymentRefundRepository paymentRefundRepository;
    private final AccountRepository accountRepository;
    private final LedgerService ledgerService;
    private final OutboxService outboxService;
    private final IdempotencyService idempotencyService;
    private final TransactionTemplate transactionTemplate;
    private final LedgerCoreMetrics metrics;

    public DisputeService(
            DisputeRepository disputeRepository,
            PaymentRepository paymentRepository,
            PaymentRefundRepository paymentRefundRepository,
            AccountRepository accountRepository,
            LedgerService ledgerService,
            OutboxService outboxService,
            IdempotencyService idempotencyService,
            TransactionTemplate transactionTemplate,
            LedgerCoreMetrics metrics
    ) {
        this.disputeRepository = disputeRepository;
        this.paymentRepository = paymentRepository;
        this.paymentRefundRepository = paymentRefundRepository;
        this.accountRepository = accountRepository;
        this.ledgerService = ledgerService;
        this.outboxService = outboxService;
        this.idempotencyService = idempotencyService;
        this.transactionTemplate = transactionTemplate;
        this.metrics = metrics;
    }

    public IdempotencyService.IdempotencyExecution<DisputeResponse> createDispute(
            CreateDisputeRequest request,
            String idempotencyKey,
            String correlationId,
            Authentication authentication
    ) {
        if (!StringUtils.hasText(idempotencyKey) || idempotencyKey.trim().length() > 128) {
            throw new DomainValidationException("Header Idempotency-Key é obrigatório e deve ter entre 1 e 128 caracteres.");
        }
        String trimmedDescription = StringUtils.hasText(request.reasonDescription())
                ? request.reasonDescription().trim()
                : null;
        if (trimmedDescription != null && trimmedDescription.length() > 255) {
            throw new DomainValidationException("reasonDescription deve ter no máximo 255 caracteres.");
        }

        Payment payment = loadAuthorizedPayment(request.paymentId(), authentication);
        CreateDisputeRequest canonicalRequest = new CreateDisputeRequest(
                payment.getId(),
                request.amountCents(),
                request.reasonCode(),
                trimmedDescription
        );

        return idempotencyService.executeScoped(
                "dispute:" + payment.getId(),
                payment.getMerchantId(),
                idempotencyKey,
                canonicalRequest,
                201,
                DisputeResponse.class,
                () -> transactionTemplate.execute(status ->
                        executeCreateDisputeTransaction(payment.getId(), canonicalRequest, idempotencyKey.trim(), correlationId)
                )
        );
    }

    @Transactional
    public DisputeResponse resolveDispute(
            UUID disputeId,
            ResolveDisputeRequest request,
            String correlationId,
            Authentication authentication
    ) {
        String trimmedNotes = request.resolutionNotes() == null ? "" : request.resolutionNotes().trim();
        if (trimmedNotes.length() < 3 || trimmedNotes.length() > 500) {
            throw new DomainValidationException("resolutionNotes deve ter entre 3 e 500 caracteres úteis.");
        }

        Dispute dispute = disputeRepository.findById(disputeId)
                .orElseThrow(() -> new ResourceNotFoundException("Disputa não encontrada: " + disputeId));

        if (dispute.getStatus() != DisputeStatus.OPEN) {
            throw new InvalidPaymentStateException(
                    "Disputa " + disputeId + " não está em estado OPEN (estado atual: " + dispute.getStatus() + ")."
            );
        }

        UUID resolvedBy = (authentication != null && authentication.getPrincipal() instanceof AuthenticatedOperator op)
                ? op.id()
                : null;

        Account merchantAccount = accountRepository.findById(dispute.getAccountId())
                .orElseThrow(() -> new ResourceNotFoundException("Conta MERCHANT não encontrada: " + dispute.getAccountId()));
        if (!merchantAccount.isActive()) {
            throw new DomainValidationException("Conta MERCHANT " + merchantAccount.getId() + " não está ACTIVE.");
        }

        UUID resolutionLedgerTxId = null;
        long disputeFeeCents = 0L;
        DisputeStatus targetStatus;
        String actionTag;

        if (request.outcome() == DisputeOutcome.WON) {
            Account escrowAccount = accountRepository
                    .findFirstByAccountTypeAndStatusOrderByCreatedAtAsc(AccountType.ESCROW, AccountStatus.ACTIVE)
                    .orElseThrow(() -> new ResourceNotFoundException("Conta sistêmica ESCROW ativa não encontrada."));

            LedgerTransaction releaseTx = ledgerService.postTransaction(new LedgerPostingCommand(
                    LedgerReferenceType.DISPUTE_RELEASE,
                    dispute.getId(),
                    "Liberação de disputa ganha " + dispute.getId(),
                    dispute.getCurrency(),
                    correlationId,
                    List.of(
                            new LedgerPostingCommand.LedgerLeg(escrowAccount.getId(), EntryDirection.DEBIT, dispute.getAmountCents()),
                            new LedgerPostingCommand.LedgerLeg(merchantAccount.getId(), EntryDirection.CREDIT, dispute.getAmountCents())
                    )
            ));
            resolutionLedgerTxId = releaseTx.getId();
            targetStatus = DisputeStatus.WON;
            actionTag = "won";
        } else {
            if (Boolean.TRUE.equals(request.applyDisputeFee())) {
                if (merchantAccount.getAvailableBalanceCents() < DISPUTE_FEE_CENTS) {
                    throw new DomainValidationException(
                            "Saldo insuficiente na conta MERCHANT " + merchantAccount.getId()
                                    + " para debitar tarifa de disputa de " + DISPUTE_FEE_CENTS + " centavos."
                    );
                }
                Account platformFeeAccount = accountRepository
                        .findFirstByAccountTypeAndStatusOrderByCreatedAtAsc(AccountType.PLATFORM_FEE, AccountStatus.ACTIVE)
                        .orElseThrow(() -> new ResourceNotFoundException("Conta sistêmica PLATFORM_FEE ativa não encontrada."));

                LedgerTransaction feeTx = ledgerService.postTransaction(new LedgerPostingCommand(
                        LedgerReferenceType.DISPUTE_FEE,
                        dispute.getId(),
                        "Tarifa de chargeback perdido " + dispute.getId(),
                        dispute.getCurrency(),
                        correlationId,
                        List.of(
                                new LedgerPostingCommand.LedgerLeg(merchantAccount.getId(), EntryDirection.DEBIT, DISPUTE_FEE_CENTS),
                                new LedgerPostingCommand.LedgerLeg(platformFeeAccount.getId(), EntryDirection.CREDIT, DISPUTE_FEE_CENTS)
                        )
                ));
                resolutionLedgerTxId = feeTx.getId();
                disputeFeeCents = DISPUTE_FEE_CENTS;
            }
            targetStatus = DisputeStatus.LOST;
            actionTag = "lost";
        }

        dispute.resolve(targetStatus, resolutionLedgerTxId, disputeFeeCents, trimmedNotes, resolvedBy, Instant.now());
        Dispute saved = disputeRepository.saveAndFlush(dispute);

        recordDisputeResolvedOutbox(saved, correlationId);
        metrics.recordDisputeEvent(actionTag, saved.getReasonCode());

        return toResponse(saved);
    }

    @Transactional(readOnly = true)
    public PageResponse<DisputeResponse> listDisputes(
            DisputeStatus status,
            UUID paymentId,
            DisputeReasonCode reasonCode,
            int page,
            int size,
            Authentication authentication
    ) {
        UUID filterMerchantId = null;
        if (authentication != null && authentication.getPrincipal() instanceof AuthenticatedMerchant merchant) {
            filterMerchantId = merchant.id();
        }

        UUID scopedMerchantId = filterMerchantId;
        Specification<Dispute> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (scopedMerchantId != null) {
                predicates.add(cb.equal(root.get("merchantId"), scopedMerchantId));
            }
            if (status != null) {
                predicates.add(cb.equal(root.get("status"), status));
            }
            if (paymentId != null) {
                predicates.add(cb.equal(root.get("paymentId"), paymentId));
            }
            if (reasonCode != null) {
                predicates.add(cb.equal(root.get("reasonCode"), reasonCode));
            }
            return cb.and(predicates.toArray(Predicate[]::new));
        };

        var pageable = PageRequest.of(page, size, Sort.by(Sort.Direction.DESC, "createdAt").and(Sort.by("id")));
        Page<Dispute> result = disputeRepository.findAll(spec, pageable);
        return PageResponse.from(result, this::toResponse);
    }

    @Transactional(readOnly = true)
    public DisputeResponse getDisputeById(UUID disputeId, Authentication authentication) {
        Dispute dispute = disputeRepository.findById(disputeId)
                .orElseThrow(() -> new ResourceNotFoundException("Disputa não encontrada: " + disputeId));

        if (authentication != null && authentication.getPrincipal() instanceof AuthenticatedMerchant merchant
                && !dispute.getMerchantId().equals(merchant.id())) {
            throw new AccessDeniedException("Merchant autenticado não tem acesso a disputa de outro merchant.");
        }

        return toResponse(dispute);
    }

    private DisputeResponse executeCreateDisputeTransaction(
            UUID paymentId,
            CreateDisputeRequest request,
            String idempotencyKey,
            String correlationId
    ) {
        Payment payment = paymentRepository.findById(paymentId)
                .orElseThrow(() -> new ResourceNotFoundException("Pagamento não encontrado: " + paymentId));

        if (payment.getStatus() != PaymentStatus.SETTLED && payment.getStatus() != PaymentStatus.PARTIALLY_REFUNDED) {
            throw new DomainValidationException(
                    "Disputa permitida apenas para pagamentos SETTLED ou PARTIALLY_REFUNDED (status atual: "
                            + payment.getStatus() + ")."
            );
        }

        long totalRefundedCents = paymentRefundRepository.findByPaymentIdOrderByCreatedAtAscIdAsc(paymentId).stream()
                .mapToLong(PaymentRefund::getAmountCents)
                .reduce(0L, Math::addExact);
        long totalActiveOrLostDisputesCents = disputeRepository.sumActiveOrLostAmountByPaymentId(paymentId);
        long maxDisputableCents = payment.getAmountCents() - totalRefundedCents - totalActiveOrLostDisputesCents;

        if (request.amountCents() <= 0L || request.amountCents() > maxDisputableCents) {
            throw new DomainValidationException(
                    "amountCents da disputa inválido: máximo disputável é " + Math.max(0L, maxDisputableCents)
                            + " centavos (solicitado: " + request.amountCents() + ")."
            );
        }

        Account merchantAccount = accountRepository
                .findFirstByMerchantIdAndAccountTypeAndStatusOrderByCreatedAtAsc(
                        payment.getMerchantId(),
                        AccountType.MERCHANT,
                        AccountStatus.ACTIVE
                )
                .orElseThrow(() -> new ResourceNotFoundException(
                        "Conta MERCHANT ativa não encontrada para merchant " + payment.getMerchantId()
                ));
        Account escrowAccount = accountRepository
                .findFirstByAccountTypeAndStatusOrderByCreatedAtAsc(AccountType.ESCROW, AccountStatus.ACTIVE)
                .orElseThrow(() -> new ResourceNotFoundException("Conta sistêmica ESCROW ativa não encontrada."));

        if (merchantAccount.getAvailableBalanceCents() < request.amountCents()) {
            throw new DomainValidationException(
                    "Saldo insuficiente na conta MERCHANT " + merchantAccount.getId()
                            + " para retenção DISPUTE_HOLD (disponível: " + merchantAccount.getAvailableBalanceCents()
                            + ", solicitado: " + request.amountCents() + ")."
            );
        }

        UUID disputeId = UUID.randomUUID();
        LedgerTransaction holdTx = ledgerService.postTransaction(new LedgerPostingCommand(
                LedgerReferenceType.DISPUTE_HOLD,
                disputeId,
                "Retenção de disputa " + request.reasonCode().name() + " do pagamento " + payment.getId(),
                payment.getCurrency(),
                correlationId,
                List.of(
                        new LedgerPostingCommand.LedgerLeg(merchantAccount.getId(), EntryDirection.DEBIT, request.amountCents()),
                        new LedgerPostingCommand.LedgerLeg(escrowAccount.getId(), EntryDirection.CREDIT, request.amountCents())
                )
        ));

        Dispute saved = disputeRepository.saveAndFlush(new Dispute(
                disputeId,
                payment.getMerchantId(),
                payment.getId(),
                merchantAccount.getId(),
                holdTx.getId(),
                request.amountCents(),
                payment.getCurrency(),
                request.reasonCode(),
                request.reasonDescription(),
                idempotencyKey,
                correlationId
        ));

        recordDisputeOpenedOutbox(saved, correlationId);
        metrics.recordDisputeEvent("opened", saved.getReasonCode());

        return toResponse(saved);
    }

    private Payment loadAuthorizedPayment(UUID paymentId, Authentication authentication) {
        Payment payment = paymentRepository.findById(paymentId)
                .orElseThrow(() -> new ResourceNotFoundException("Pagamento não encontrado: " + paymentId));
        if (authentication != null && authentication.getPrincipal() instanceof AuthenticatedMerchant merchant
                && !merchant.id().equals(payment.getMerchantId())) {
            throw new AccessDeniedException("Merchant autenticado não tem acesso a pagamento de outro merchant.");
        }
        return payment;
    }

    private void recordDisputeOpenedOutbox(Dispute dispute, String correlationId) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("disputeId", dispute.getId());
        payload.put("paymentId", dispute.getPaymentId());
        payload.put("accountId", dispute.getAccountId());
        payload.put("holdLedgerTransactionId", dispute.getHoldLedgerTransactionId());
        payload.put("amountCents", dispute.getAmountCents());
        payload.put("disputeFeeCents", dispute.getDisputeFeeCents());
        payload.put("currency", dispute.getCurrency());
        payload.put("reasonCode", dispute.getReasonCode().name());
        payload.put("status", dispute.getStatus().name());

        outboxService.recordEvent(
                "DISPUTE",
                dispute.getId(),
                dispute.getMerchantId(),
                "dispute.opened",
                correlationId,
                payload
        );
    }

    private void recordDisputeResolvedOutbox(Dispute dispute, String correlationId) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("disputeId", dispute.getId());
        payload.put("paymentId", dispute.getPaymentId());
        payload.put("accountId", dispute.getAccountId());
        payload.put("resolutionLedgerTransactionId", dispute.getResolutionLedgerTransactionId());
        payload.put("amountCents", dispute.getAmountCents());
        payload.put("disputeFeeCents", dispute.getDisputeFeeCents());
        payload.put("currency", dispute.getCurrency());
        payload.put("reasonCode", dispute.getReasonCode().name());
        payload.put("status", dispute.getStatus().name());
        payload.put("resolvedBy", dispute.getResolvedBy());
        payload.put("resolvedAt", dispute.getResolvedAt());

        outboxService.recordEvent(
                "DISPUTE",
                dispute.getId(),
                dispute.getMerchantId(),
                "dispute.resolved",
                correlationId,
                payload
        );
    }

    private DisputeResponse toResponse(Dispute dispute) {
        return new DisputeResponse(
                dispute.getId(),
                dispute.getMerchantId(),
                dispute.getPaymentId(),
                dispute.getAccountId(),
                dispute.getHoldLedgerTransactionId(),
                dispute.getResolutionLedgerTransactionId(),
                dispute.getAmountCents(),
                dispute.getDisputeFeeCents(),
                dispute.getCurrency(),
                dispute.getReasonCode(),
                dispute.getReasonDescription(),
                dispute.getResolutionNotes(),
                dispute.getStatus(),
                dispute.getResolvedBy(),
                dispute.getResolvedAt(),
                dispute.getIdempotencyKey(),
                dispute.getCorrelationId(),
                dispute.getCreatedAt(),
                dispute.getUpdatedAt()
        );
    }
}
