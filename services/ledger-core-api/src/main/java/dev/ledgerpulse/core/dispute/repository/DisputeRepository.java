package dev.ledgerpulse.core.dispute.repository;

import dev.ledgerpulse.core.dispute.domain.Dispute;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.UUID;

public interface DisputeRepository extends JpaRepository<Dispute, UUID>, JpaSpecificationExecutor<Dispute> {

    @Query("""
            SELECT COALESCE(SUM(d.amountCents), 0)
            FROM Dispute d
            WHERE d.paymentId = :paymentId
              AND (d.status = dev.ledgerpulse.core.dispute.domain.DisputeStatus.OPEN
                   OR d.status = dev.ledgerpulse.core.dispute.domain.DisputeStatus.LOST)
            """)
    long sumActiveOrLostAmountByPaymentId(@Param("paymentId") UUID paymentId);
}
