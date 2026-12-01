package dev.ledgerpulse.core.audit.repository;

import dev.ledgerpulse.core.audit.domain.OperatorAuditLog;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

import java.util.UUID;

public interface OperatorAuditLogRepository
        extends JpaRepository<OperatorAuditLog, UUID>, JpaSpecificationExecutor<OperatorAuditLog> {
}
