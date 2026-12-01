package dev.ledgerpulse.core.audit.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import dev.ledgerpulse.core.audit.api.OperatorAuditLogResponse;
import dev.ledgerpulse.core.audit.domain.OperatorAuditLog;
import dev.ledgerpulse.core.audit.repository.OperatorAuditLogRepository;
import dev.ledgerpulse.core.auth.repository.UserAccountRepository;
import dev.ledgerpulse.core.security.AuthenticatedMerchant;
import dev.ledgerpulse.core.security.AuthenticatedOperator;
import dev.ledgerpulse.core.web.PageResponse;
import jakarta.persistence.criteria.Predicate;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
public class OperatorAuditService {

    private static final Logger log = LoggerFactory.getLogger(OperatorAuditService.class);
    private static final String CSV_HEADER =
            "id,createdAt,actorUserId,actorEmail,actorRole,action,resourceType,resourceId,correlationId,detailsJson";

    private final OperatorAuditLogRepository auditLogRepository;
    private final UserAccountRepository userAccountRepository;
    private final ObjectMapper objectMapper;

    public OperatorAuditService(
            OperatorAuditLogRepository auditLogRepository,
            UserAccountRepository userAccountRepository,
            ObjectMapper objectMapper
    ) {
        this.auditLogRepository = auditLogRepository;
        this.userAccountRepository = userAccountRepository;
        this.objectMapper = objectMapper;
    }

    @Transactional
    public OperatorAuditLog recordAction(
            String action,
            String resourceType,
            UUID resourceId,
            Map<String, Object> details,
            String correlationId
    ) {
        ActorIdentity actor = resolveCurrentActor();
        String detailsJson = serializeDetails(details);
        String effectiveCorrelationId = StringUtils.hasText(correlationId)
                ? truncate(correlationId.trim(), 64)
                : UUID.randomUUID().toString();

        OperatorAuditLog entry = new OperatorAuditLog(
                UUID.randomUUID(),
                actor.userId(),
                truncate(actor.email(), 160),
                truncate(actor.role(), 30),
                truncate(action, 60),
                truncate(resourceType, 40),
                resourceId,
                detailsJson,
                effectiveCorrelationId
        );
        return auditLogRepository.saveAndFlush(entry);
    }

    @Transactional(readOnly = true)
    public PageResponse<OperatorAuditLogResponse> listAuditLogs(
            String action,
            String resourceType,
            String actorEmail,
            int page,
            int size
    ) {
        Specification<OperatorAuditLog> spec = buildSpec(action, resourceType, actorEmail);
        var pageable = PageRequest.of(page, size, Sort.by(Sort.Direction.DESC, "createdAt").and(Sort.by("id")));
        return PageResponse.from(auditLogRepository.findAll(spec, pageable), OperatorAuditLogResponse::from);
    }

    @Transactional(readOnly = true)
    public String exportAuditLogsCsv(
            String action,
            String resourceType,
            String actorEmail
    ) {
        Specification<OperatorAuditLog> spec = buildSpec(action, resourceType, actorEmail);
        var sort = Sort.by(Sort.Direction.DESC, "createdAt").and(Sort.by("id"));
        List<OperatorAuditLog> logs = auditLogRepository.findAll(spec, sort);

        StringBuilder csv = new StringBuilder(CSV_HEADER).append('\n');
        for (OperatorAuditLog entry : logs) {
            csv.append(entry.getId()).append(',')
                    .append(entry.getCreatedAt()).append(',')
                    .append(entry.getActorUserId() != null ? entry.getActorUserId() : "").append(',')
                    .append(escapeCsv(entry.getActorEmail())).append(',')
                    .append(escapeCsv(entry.getActorRole())).append(',')
                    .append(escapeCsv(entry.getAction())).append(',')
                    .append(escapeCsv(entry.getResourceType())).append(',')
                    .append(entry.getResourceId() != null ? entry.getResourceId() : "").append(',')
                    .append(escapeCsv(entry.getCorrelationId())).append(',')
                    .append(escapeCsv(entry.getDetailsJson())).append('\n');
        }
        return csv.toString();
    }

    private Specification<OperatorAuditLog> buildSpec(
            String action,
            String resourceType,
            String actorEmail
    ) {
        return (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (StringUtils.hasText(action)) {
                predicates.add(cb.equal(root.get("action"), action.trim()));
            }
            if (StringUtils.hasText(resourceType)) {
                predicates.add(cb.equal(root.get("resourceType"), resourceType.trim()));
            }
            if (StringUtils.hasText(actorEmail)) {
                predicates.add(cb.equal(cb.lower(root.get("actorEmail")), actorEmail.trim().toLowerCase()));
            }
            return cb.and(predicates.toArray(Predicate[]::new));
        };
    }

    private ActorIdentity resolveCurrentActor() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !auth.isAuthenticated()) {
            return new ActorIdentity(null, "system@ledgerpulse.dev", "SYSTEM");
        }
        Object principal = auth.getPrincipal();
        if (principal instanceof AuthenticatedOperator op) {
            UUID validUserId = (op.id() != null && userAccountRepository.existsById(op.id())) ? op.id() : null;
            String email = StringUtils.hasText(op.email()) ? op.email().trim() : "operator@ledgerpulse.dev";
            String role = op.role() != null ? op.role().name() : "OPERATOR";
            return new ActorIdentity(validUserId, email, role);
        }
        if (principal instanceof AuthenticatedMerchant merchant) {
            return new ActorIdentity(null, "merchant:" + merchant.id(), "MERCHANT");
        }
        String fallbackEmail = StringUtils.hasText(auth.getName()) ? auth.getName().trim() : "system@ledgerpulse.dev";
        String fallbackRole = auth.getAuthorities().stream()
                .map(GrantedAuthority::getAuthority)
                .map(a -> a.startsWith("ROLE_") ? a.substring(5) : a)
                .findFirst()
                .orElse("SYSTEM");
        return new ActorIdentity(null, fallbackEmail, fallbackRole);
    }

    private String serializeDetails(Map<String, Object> details) {
        if (details == null || details.isEmpty()) {
            return "{}";
        }
        try {
            return objectMapper.writeValueAsString(details);
        } catch (JsonProcessingException ex) {
            log.warn("Falha ao serializar detailsJson de auditoria: {}", ex.getMessage());
            return "{}";
        }
    }

    private static String truncate(String value, int maxLength) {
        if (value == null) {
            return "";
        }
        String trimmed = value.trim();
        return trimmed.length() <= maxLength ? trimmed : trimmed.substring(0, maxLength);
    }

    private static String escapeCsv(String value) {
        if (value == null) {
            return "";
        }
        boolean mustQuote = value.indexOf(',') >= 0
                || value.indexOf('"') >= 0
                || value.indexOf('\n') >= 0
                || value.indexOf('\r') >= 0;
        if (!mustQuote) {
            return value;
        }
        return '"' + value.replace("\"", "\"\"") + '"';
    }

    private record ActorIdentity(UUID userId, String email, String role) {
    }
}
