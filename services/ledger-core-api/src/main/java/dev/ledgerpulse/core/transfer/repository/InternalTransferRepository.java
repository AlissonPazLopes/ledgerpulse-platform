package dev.ledgerpulse.core.transfer.repository;

import dev.ledgerpulse.core.transfer.domain.InternalTransfer;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

import java.util.UUID;

public interface InternalTransferRepository
        extends JpaRepository<InternalTransfer, UUID>, JpaSpecificationExecutor<InternalTransfer> {
}
