package dev.ledgerpulse.core.ledger.repository;

import dev.ledgerpulse.core.ledger.domain.Account;
import dev.ledgerpulse.core.ledger.domain.AccountStatus;
import dev.ledgerpulse.core.ledger.domain.AccountType;
import dev.ledgerpulse.core.web.DomainValidationException;
import dev.ledgerpulse.core.web.ResourceNotFoundException;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

import java.util.Optional;
import java.util.UUID;

public interface AccountRepository extends JpaRepository<Account, UUID>, JpaSpecificationExecutor<Account> {

    Optional<Account> findFirstByAccountTypeAndStatusOrderByCreatedAtAsc(
            AccountType accountType,
            AccountStatus status
    );

    Optional<Account> findFirstByMerchantIdAndAccountTypeAndStatusOrderByCreatedAtAsc(
            UUID merchantId,
            AccountType accountType,
            AccountStatus status
    );

    Optional<Account> findFirstByMerchantIdAndAccountTypeOrderByCreatedAtAsc(
            UUID merchantId,
            AccountType accountType
    );

    default Account requireActiveMerchantAccount(UUID merchantId) {
        return findFirstByMerchantIdAndAccountTypeAndStatusOrderByCreatedAtAsc(
                        merchantId,
                        AccountType.MERCHANT,
                        AccountStatus.ACTIVE
                )
                .orElseGet(() -> {
                    Optional<Account> existing = findFirstByMerchantIdAndAccountTypeOrderByCreatedAtAsc(
                            merchantId,
                            AccountType.MERCHANT
                    );
                    if (existing.isPresent()) {
                        Account account = existing.get();
                        throw new DomainValidationException(
                                "Conta " + account.getId()
                                        + " está bloqueada (" + account.getStatus()
                                        + ") e não aceita movimentações."
                        );
                    }
                    throw new ResourceNotFoundException(
                            "Conta MERCHANT ativa não encontrada para merchant: " + merchantId
                    );
                });
    }
}
