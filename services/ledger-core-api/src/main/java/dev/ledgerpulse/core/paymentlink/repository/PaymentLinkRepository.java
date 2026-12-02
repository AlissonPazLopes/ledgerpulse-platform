package dev.ledgerpulse.core.paymentlink.repository;

import dev.ledgerpulse.core.paymentlink.domain.PaymentLink;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

import java.util.Optional;
import java.util.UUID;

public interface PaymentLinkRepository extends JpaRepository<PaymentLink, UUID>, JpaSpecificationExecutor<PaymentLink> {

    Optional<PaymentLink> findByCode(String code);

    boolean existsByCode(String code);
}
