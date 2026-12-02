package dev.ledgerpulse.core.auth.service;

import dev.ledgerpulse.core.audit.service.OperatorAuditService;
import dev.ledgerpulse.core.auth.api.CreateOperatorUserRequest;
import dev.ledgerpulse.core.auth.api.OperatorUserResponse;
import dev.ledgerpulse.core.auth.api.UpdateOperatorRoleRequest;
import dev.ledgerpulse.core.auth.api.UpdateOperatorStatusRequest;
import dev.ledgerpulse.core.auth.domain.UserAccount;
import dev.ledgerpulse.core.auth.domain.UserRole;
import dev.ledgerpulse.core.auth.domain.UserStatus;
import dev.ledgerpulse.core.auth.repository.UserAccountRepository;
import dev.ledgerpulse.core.security.AuthenticatedOperator;
import dev.ledgerpulse.core.web.DomainValidationException;
import dev.ledgerpulse.core.web.PageResponse;
import dev.ledgerpulse.core.web.ResourceNotFoundException;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

@Service
public class AdminUserService {

    private final UserAccountRepository userAccountRepository;
    private final PasswordEncoder passwordEncoder;
    private final OperatorAuditService operatorAuditService;

    public AdminUserService(
            UserAccountRepository userAccountRepository,
            PasswordEncoder passwordEncoder,
            OperatorAuditService operatorAuditService
    ) {
        this.userAccountRepository = userAccountRepository;
        this.passwordEncoder = passwordEncoder;
        this.operatorAuditService = operatorAuditService;
    }

    @Transactional(readOnly = true)
    public PageResponse<OperatorUserResponse> listUsers(
            UserRole role,
            UserStatus status,
            int page,
            int size
    ) {
        Specification<UserAccount> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (role != null) {
                predicates.add(cb.equal(root.get("role"), role));
            }
            if (status != null) {
                predicates.add(cb.equal(root.get("status"), status));
            }
            return cb.and(predicates.toArray(Predicate[]::new));
        };

        var pageable = PageRequest.of(page, size, Sort.by(Sort.Direction.DESC, "createdAt").and(Sort.by("id")));
        return PageResponse.from(userAccountRepository.findAll(spec, pageable), OperatorUserResponse::from);
    }

    @Transactional
    public OperatorUserResponse createUser(CreateOperatorUserRequest request, String correlationId) {
        String trimmedName = request.name() == null ? "" : request.name().trim();
        if (trimmedName.length() < 3 || trimmedName.length() > 120) {
            throw new DomainValidationException("name deve ter entre 3 e 120 caracteres úteis.");
        }
        String normalizedEmail = request.email() == null ? "" : request.email().trim().toLowerCase(Locale.ROOT);
        if (normalizedEmail.isEmpty() || normalizedEmail.length() > 160) {
            throw new DomainValidationException("email inválido.");
        }
        if (userAccountRepository.existsByEmailIgnoreCase(normalizedEmail)) {
            throw new DomainValidationException("Já existe operador cadastrado com o email informado.");
        }
        String password = request.password() == null ? "" : request.password();
        if (password.isBlank() || password.length() < 8 || password.length() > 100) {
            throw new DomainValidationException("password deve ter entre 8 e 100 caracteres.");
        }

        String encodedPassword = passwordEncoder.encode(password);
        UserAccount saved = userAccountRepository.saveAndFlush(new UserAccount(
                UUID.randomUUID(),
                trimmedName,
                normalizedEmail,
                encodedPassword,
                request.role(),
                UserStatus.ACTIVE
        ));

        Map<String, Object> details = new LinkedHashMap<>();
        details.put("name", saved.getName());
        details.put("email", saved.getEmail());
        details.put("role", saved.getRole().name());
        details.put("status", saved.getStatus().name());
        operatorAuditService.recordAction(
                "USER_CREATED",
                "USER",
                saved.getId(),
                details,
                correlationId
        );

        return OperatorUserResponse.from(saved);
    }

    @Transactional
    public OperatorUserResponse updateUserRole(
            UUID userId,
            UpdateOperatorRoleRequest request,
            Authentication authentication,
            String correlationId
    ) {
        UserAccount user = userAccountRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Operador não encontrado: " + userId));

        if (isCurrentOperator(user.getId(), authentication) && request.role() != UserRole.ADMIN) {
            throw new DomainValidationException("Operador autenticado não pode rebaixar a própria role.");
        }

        UserRole previousRole = user.getRole();
        user.updateRole(request.role());
        UserAccount saved = userAccountRepository.saveAndFlush(user);

        Map<String, Object> details = new LinkedHashMap<>();
        details.put("email", saved.getEmail());
        details.put("previousRole", previousRole.name());
        details.put("newRole", saved.getRole().name());
        operatorAuditService.recordAction(
                "USER_ROLE_CHANGED",
                "USER",
                saved.getId(),
                details,
                correlationId
        );

        return OperatorUserResponse.from(saved);
    }

    @Transactional
    public OperatorUserResponse updateUserStatus(
            UUID userId,
            UpdateOperatorStatusRequest request,
            Authentication authentication,
            String correlationId
    ) {
        UserAccount user = userAccountRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Operador não encontrado: " + userId));

        if (isCurrentOperator(user.getId(), authentication) && request.status() != UserStatus.ACTIVE) {
            throw new DomainValidationException("Operador autenticado não pode inativar a própria conta.");
        }

        UserStatus previousStatus = user.getStatus();
        user.updateStatus(request.status());
        UserAccount saved = userAccountRepository.saveAndFlush(user);

        Map<String, Object> details = new LinkedHashMap<>();
        details.put("email", saved.getEmail());
        details.put("previousStatus", previousStatus.name());
        details.put("newStatus", saved.getStatus().name());
        operatorAuditService.recordAction(
                "USER_STATUS_CHANGED",
                "USER",
                saved.getId(),
                details,
                correlationId
        );

        return OperatorUserResponse.from(saved);
    }

    private static boolean isCurrentOperator(UUID targetUserId, Authentication authentication) {
        if (authentication != null && authentication.getPrincipal() instanceof AuthenticatedOperator operator) {
            return targetUserId.equals(operator.id());
        }
        return false;
    }
}
