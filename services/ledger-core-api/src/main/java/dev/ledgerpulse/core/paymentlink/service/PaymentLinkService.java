package dev.ledgerpulse.core.paymentlink.service;

import dev.ledgerpulse.core.audit.service.OperatorAuditService;
import dev.ledgerpulse.core.auth.domain.Merchant;
import dev.ledgerpulse.core.auth.repository.MerchantRepository;
import dev.ledgerpulse.core.idempotency.IdempotencyService;
import dev.ledgerpulse.core.observability.LedgerCoreMetrics;
import dev.ledgerpulse.core.payment.api.CreatePaymentRequest;
import dev.ledgerpulse.core.payment.api.PaymentResponse;
import dev.ledgerpulse.core.payment.domain.PaymentMethod;
import dev.ledgerpulse.core.payment.service.PaymentService;
import dev.ledgerpulse.core.paymentlink.api.CreatePaymentLinkRequest;
import dev.ledgerpulse.core.paymentlink.api.PaymentLinkCheckoutRequest;
import dev.ledgerpulse.core.paymentlink.api.PaymentLinkResponse;
import dev.ledgerpulse.core.paymentlink.domain.PaymentLink;
import dev.ledgerpulse.core.paymentlink.domain.PaymentLinkStatus;
import dev.ledgerpulse.core.paymentlink.repository.PaymentLinkRepository;
import dev.ledgerpulse.core.security.AuthenticatedMerchant;
import dev.ledgerpulse.core.web.DomainValidationException;
import dev.ledgerpulse.core.web.PageResponse;
import dev.ledgerpulse.core.web.ResourceNotFoundException;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.util.StringUtils;

import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
public class PaymentLinkService {

    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static final HexFormat HEX_FORMAT = HexFormat.of();

    private final PaymentLinkRepository paymentLinkRepository;
    private final MerchantRepository merchantRepository;
    private final PaymentService paymentService;
    private final OperatorAuditService operatorAuditService;
    private final TransactionTemplate transactionTemplate;
    private final LedgerCoreMetrics metrics;

    public PaymentLinkService(
            PaymentLinkRepository paymentLinkRepository,
            MerchantRepository merchantRepository,
            PaymentService paymentService,
            OperatorAuditService operatorAuditService,
            TransactionTemplate transactionTemplate,
            LedgerCoreMetrics metrics
    ) {
        this.paymentLinkRepository = paymentLinkRepository;
        this.merchantRepository = merchantRepository;
        this.paymentService = paymentService;
        this.operatorAuditService = operatorAuditService;
        this.transactionTemplate = transactionTemplate;
        this.metrics = metrics;
    }

    @Transactional
    public PaymentLinkResponse createPaymentLink(
            CreatePaymentLinkRequest request,
            Authentication authentication,
            String correlationId
    ) {
        UUID merchantId = resolveCreateMerchantId(request.merchantId(), authentication);
        Merchant merchant = merchantRepository.findById(merchantId)
                .orElseThrow(() -> new ResourceNotFoundException("Merchant não encontrado: " + merchantId));
        if (!merchant.isActive()) {
            throw new DomainValidationException("Merchant " + merchantId + " não está ACTIVE.");
        }
        if (!"BRL".equals(request.currency())) {
            throw new DomainValidationException("Moeda não suportada: apenas BRL é aceita no v1.");
        }

        String trimmedTitle = request.title() == null ? "" : request.title().trim();
        if (trimmedTitle.length() < 3 || trimmedTitle.length() > 120) {
            throw new DomainValidationException("title deve ter entre 3 e 120 caracteres úteis.");
        }
        String normalizedDescription = StringUtils.hasText(request.description())
                ? request.description().trim()
                : null;

        Instant expiresAt = request.expiresInHours() != null
                ? Instant.now().plus(Duration.ofHours(request.expiresInHours()))
                : null;

        String code = generateUniqueCode();
        PaymentLink saved = paymentLinkRepository.saveAndFlush(new PaymentLink(
                UUID.randomUUID(),
                merchant.getId(),
                code,
                trimmedTitle,
                normalizedDescription,
                request.amountCents(),
                request.currency(),
                request.allowedMethods(),
                request.maxUses(),
                expiresAt
        ));

        Map<String, Object> details = new LinkedHashMap<>();
        details.put("merchantId", saved.getMerchantId());
        details.put("code", saved.getCode());
        details.put("title", saved.getTitle());
        details.put("amountCents", saved.getAmountCents());
        details.put("currency", saved.getCurrency());
        details.put("allowedMethods", saved.getAllowedMethodsList().stream().map(PaymentMethod::name).toList());
        details.put("maxUses", saved.getMaxUses());
        details.put("expiresAt", saved.getExpiresAt());
        operatorAuditService.recordAction(
                "PAYMENT_LINK_CREATED",
                "PAYMENT_LINK",
                saved.getId(),
                details,
                correlationId
        );

        return PaymentLinkResponse.from(saved);
    }

    @Transactional(readOnly = true)
    public PageResponse<PaymentLinkResponse> listPaymentLinks(
            PaymentLinkStatus status,
            UUID merchantId,
            int page,
            int size,
            Authentication authentication
    ) {
        UUID effectiveMerchantId = merchantId;
        if (authentication != null && authentication.getPrincipal() instanceof AuthenticatedMerchant merchant) {
            if (merchantId != null && !merchantId.equals(merchant.id())) {
                throw new AccessDeniedException("Merchant autenticado não pode consultar payment links de outro merchant.");
            }
            effectiveMerchantId = merchant.id();
        }

        UUID filterMerchantId = effectiveMerchantId;
        Specification<PaymentLink> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (status != null) {
                predicates.add(cb.equal(root.get("status"), status));
            }
            if (filterMerchantId != null) {
                predicates.add(cb.equal(root.get("merchantId"), filterMerchantId));
            }
            return cb.and(predicates.toArray(Predicate[]::new));
        };

        var pageable = PageRequest.of(page, size, Sort.by(Sort.Direction.DESC, "createdAt").and(Sort.by("id")));
        return PageResponse.from(paymentLinkRepository.findAll(spec, pageable), PaymentLinkResponse::from);
    }

    @Transactional(readOnly = true)
    public PaymentLinkResponse getPaymentLinkById(UUID id, Authentication authentication) {
        PaymentLink link = paymentLinkRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Payment link não encontrado: " + id));
        enforceMerchantOwnership(link, authentication);
        return PaymentLinkResponse.from(link);
    }

    @Transactional(readOnly = true)
    public PaymentLinkResponse getPaymentLinkByCode(String code, Authentication authentication) {
        String normalizedCode = code == null ? "" : code.trim();
        PaymentLink link = paymentLinkRepository.findByCode(normalizedCode)
                .orElseThrow(() -> new ResourceNotFoundException("Payment link não encontrado para código: " + normalizedCode));
        enforceMerchantOwnership(link, authentication);
        return PaymentLinkResponse.from(link);
    }

    @Transactional
    public PaymentLinkResponse deactivatePaymentLink(
            UUID id,
            Authentication authentication,
            String correlationId
    ) {
        PaymentLink link = paymentLinkRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Payment link não encontrado: " + id));
        enforceMerchantOwnership(link, authentication);

        PaymentLinkStatus previousStatus = link.getStatus();
        link.deactivate();
        PaymentLink saved = paymentLinkRepository.saveAndFlush(link);

        Map<String, Object> details = new LinkedHashMap<>();
        details.put("merchantId", saved.getMerchantId());
        details.put("code", saved.getCode());
        details.put("previousStatus", previousStatus.name());
        details.put("newStatus", saved.getStatus().name());
        operatorAuditService.recordAction(
                "PAYMENT_LINK_DEACTIVATED",
                "PAYMENT_LINK",
                saved.getId(),
                details,
                correlationId
        );

        return PaymentLinkResponse.from(saved);
    }

    public IdempotencyService.IdempotencyExecution<PaymentResponse> checkout(
            String code,
            PaymentLinkCheckoutRequest request,
            String idempotencyKey,
            String correlationId,
            Authentication authentication
    ) {
        if (!StringUtils.hasText(idempotencyKey) || idempotencyKey.trim().length() > 128) {
            throw new DomainValidationException("Header Idempotency-Key é obrigatório e deve ter entre 1 e 128 caracteres.");
        }

        String normalizedCode = code == null ? "" : code.trim();
        PaymentLink link = paymentLinkRepository.findByCode(normalizedCode)
                .orElseThrow(() -> new ResourceNotFoundException("Payment link não encontrado para código: " + normalizedCode));
        enforceMerchantOwnership(link, authentication);

        Instant now = Instant.now();
        if (link.getStatus() == PaymentLinkStatus.ACTIVE && link.isExpiredAt(now)) {
            transactionTemplate.executeWithoutResult(txStatus -> {
                PaymentLink expiredLink = paymentLinkRepository.findById(link.getId())
                        .orElseThrow(() -> new ResourceNotFoundException("Payment link não encontrado: " + link.getId()));
                if (expiredLink.getStatus() == PaymentLinkStatus.ACTIVE && expiredLink.isExpiredAt(now)) {
                    expiredLink.markExpired();
                    paymentLinkRepository.saveAndFlush(expiredLink);
                }
            });
            throw new DomainValidationException("Payment link expirado e não aceita novos checkouts.");
        }

        if (link.getStatus() != PaymentLinkStatus.ACTIVE) {
            throw new DomainValidationException("Payment link não está ACTIVE (status atual: " + link.getStatus() + ").");
        }
        if (link.getMaxUses() != null && link.getCurrentUses() >= link.getMaxUses()) {
            throw new DomainValidationException("Payment link atingiu o limite máximo de utilizações.");
        }
        if (!link.allowsMethod(request.paymentMethod())) {
            throw new DomainValidationException(
                    "Método de pagamento " + request.paymentMethod() + " não permitido neste payment link."
            );
        }

        CreatePaymentRequest paymentRequest = new CreatePaymentRequest(
                link.getMerchantId(),
                request.payerId().trim(),
                link.getAmountCents(),
                link.getCurrency(),
                request.paymentMethod(),
                buildPaymentDescription(link),
                List.of()
        );

        IdempotencyService.IdempotencyExecution<PaymentResponse> execution =
                paymentService.createPayment(paymentRequest, idempotencyKey.trim(), correlationId, authentication);

        if (!execution.replayed()) {
            transactionTemplate.executeWithoutResult(txStatus -> {
                PaymentLink fresh = paymentLinkRepository.findById(link.getId())
                        .orElseThrow(() -> new ResourceNotFoundException("Payment link não encontrado: " + link.getId()));
                fresh.recordCheckoutUse();
                paymentLinkRepository.saveAndFlush(fresh);
            });
            metrics.recordPaymentLinkCheckout(request.paymentMethod(), execution.body().status());
        }

        return execution;
    }

    private UUID resolveCreateMerchantId(UUID requestedMerchantId, Authentication authentication) {
        if (authentication != null && authentication.getPrincipal() instanceof AuthenticatedMerchant merchant) {
            if (requestedMerchantId != null && !requestedMerchantId.equals(merchant.id())) {
                throw new AccessDeniedException("merchantId do corpo diverge do merchant autenticado na X-API-Key.");
            }
            return merchant.id();
        }
        if (requestedMerchantId == null) {
            throw new DomainValidationException("merchantId é obrigatório quando autenticado via JWT.");
        }
        return requestedMerchantId;
    }

    private static void enforceMerchantOwnership(PaymentLink link, Authentication authentication) {
        if (authentication != null && authentication.getPrincipal() instanceof AuthenticatedMerchant merchant
                && !link.getMerchantId().equals(merchant.id())) {
            throw new AccessDeniedException("Merchant autenticado não tem acesso a payment links de outro merchant.");
        }
    }

    private String generateUniqueCode() {
        for (int attempt = 0; attempt < 10; attempt++) {
            byte[] randomBytes = new byte[5];
            SECURE_RANDOM.nextBytes(randomBytes);
            String candidate = "pl_" + HEX_FORMAT.formatHex(randomBytes);
            if (!paymentLinkRepository.existsByCode(candidate)) {
                return candidate;
            }
        }
        throw new IllegalStateException("Falha ao gerar código único para payment link.");
    }

    private static String buildPaymentDescription(PaymentLink link) {
        String raw = "PaymentLink " + link.getCode() + ": " + link.getTitle();
        return raw.length() <= 255 ? raw : raw.substring(0, 255);
    }
}
