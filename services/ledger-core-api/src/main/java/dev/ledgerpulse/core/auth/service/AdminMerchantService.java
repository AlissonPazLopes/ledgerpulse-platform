package dev.ledgerpulse.core.auth.service;

import dev.ledgerpulse.core.auth.api.CreateMerchantRequest;
import dev.ledgerpulse.core.auth.api.CreateMerchantResponse;
import dev.ledgerpulse.core.auth.api.MerchantAdminResponse;
import dev.ledgerpulse.core.auth.api.RotateMerchantApiKeyResponse;
import dev.ledgerpulse.core.auth.api.UpdateMerchantStatusRequest;
import dev.ledgerpulse.core.auth.domain.Merchant;
import dev.ledgerpulse.core.auth.domain.MerchantStatus;
import dev.ledgerpulse.core.auth.repository.MerchantRepository;
import dev.ledgerpulse.core.ledger.domain.Account;
import dev.ledgerpulse.core.ledger.domain.AccountStatus;
import dev.ledgerpulse.core.ledger.domain.AccountType;
import dev.ledgerpulse.core.ledger.repository.AccountRepository;
import dev.ledgerpulse.core.observability.LedgerCoreMetrics;
import dev.ledgerpulse.core.security.ApiKeyHasher;
import dev.ledgerpulse.core.web.DomainValidationException;
import dev.ledgerpulse.core.web.PageResponse;
import dev.ledgerpulse.core.web.ResourceNotFoundException;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;

@Service
public class AdminMerchantService {

    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static final HexFormat HEX_FORMAT = HexFormat.of();

    private final MerchantRepository merchantRepository;
    private final AccountRepository accountRepository;
    private final LedgerCoreMetrics metrics;

    public AdminMerchantService(
            MerchantRepository merchantRepository,
            AccountRepository accountRepository,
            LedgerCoreMetrics metrics
    ) {
        this.merchantRepository = merchantRepository;
        this.accountRepository = accountRepository;
        this.metrics = metrics;
    }

    @Transactional(readOnly = true)
    public PageResponse<MerchantAdminResponse> listMerchants(MerchantStatus status, int page, int size) {
        Specification<Merchant> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (status != null) {
                predicates.add(cb.equal(root.get("status"), status));
            }
            return cb.and(predicates.toArray(Predicate[]::new));
        };

        var pageable = PageRequest.of(page, size, Sort.by(Sort.Direction.DESC, "createdAt").and(Sort.by("id")));
        return PageResponse.from(merchantRepository.findAll(spec, pageable), this::toAdminResponse);
    }

    @Transactional
    public CreateMerchantResponse createMerchant(CreateMerchantRequest request) {
        String trimmedName = request.name() == null ? "" : request.name().trim();
        if (trimmedName.length() < 3 || trimmedName.length() > 160) {
            throw new DomainValidationException("name deve ter entre 3 e 160 caracteres úteis.");
        }

        String rawApiKey = generateLiveApiKey();
        String apiKeyHash = ApiKeyHasher.sha256Hex(rawApiKey);

        Merchant savedMerchant = merchantRepository.saveAndFlush(new Merchant(
                UUID.randomUUID(),
                trimmedName,
                apiKeyHash,
                request.defaultFeeBps(),
                MerchantStatus.ACTIVE
        ));

        Account primaryAccount = accountRepository.saveAndFlush(new Account(
                UUID.randomUUID(),
                savedMerchant.getId(),
                AccountType.MERCHANT,
                buildPrimaryHolderName(trimmedName),
                "BRL",
                AccountStatus.ACTIVE
        ));

        return new CreateMerchantResponse(
                savedMerchant.getId(),
                savedMerchant.getName(),
                savedMerchant.getDefaultFeeBps(),
                savedMerchant.getStatus(),
                primaryAccount.getId(),
                rawApiKey,
                savedMerchant.getApiKeyFingerprint(),
                savedMerchant.getCreatedAt()
        );
    }

    @Transactional
    public MerchantAdminResponse updateMerchantStatus(UUID merchantId, UpdateMerchantStatusRequest request) {
        Merchant merchant = merchantRepository.findById(merchantId)
                .orElseThrow(() -> new ResourceNotFoundException("Merchant não encontrado: " + merchantId));

        merchant.updateStatus(request.status());
        Merchant saved = merchantRepository.saveAndFlush(merchant);
        return toAdminResponse(saved);
    }

    @Transactional
    public RotateMerchantApiKeyResponse rotateApiKey(UUID merchantId) {
        Merchant merchant = merchantRepository.findById(merchantId)
                .orElseThrow(() -> new ResourceNotFoundException("Merchant não encontrado: " + merchantId));

        String rawApiKey = generateLiveApiKey();
        String newHash = ApiKeyHasher.sha256Hex(rawApiKey);

        merchant.rotateApiKeyHash(newHash);
        Merchant saved = merchantRepository.saveAndFlush(merchant);
        metrics.recordMerchantApiKeyRotation();

        Instant rotatedAt = saved.getUpdatedAt() != null ? saved.getUpdatedAt() : Instant.now();
        return new RotateMerchantApiKeyResponse(
                saved.getId(),
                saved.getName(),
                rawApiKey,
                saved.getApiKeyFingerprint(),
                rotatedAt
        );
    }

    private MerchantAdminResponse toAdminResponse(Merchant merchant) {
        return new MerchantAdminResponse(
                merchant.getId(),
                merchant.getName(),
                merchant.getDefaultFeeBps(),
                merchant.getStatus(),
                merchant.getApiKeyFingerprint(),
                merchant.getCreatedAt(),
                merchant.getUpdatedAt()
        );
    }

    private static String generateLiveApiKey() {
        byte[] bytes = new byte[24];
        SECURE_RANDOM.nextBytes(bytes);
        return "lp_live_" + HEX_FORMAT.formatHex(bytes);
    }

    private static String buildPrimaryHolderName(String merchantName) {
        String candidate = merchantName + " Main";
        return candidate.length() <= 160 ? candidate : merchantName.substring(0, 155) + " Main";
    }
}
