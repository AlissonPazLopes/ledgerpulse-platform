package dev.ledgerpulse.core.auth.api;

import dev.ledgerpulse.core.auth.domain.UserRole;
import dev.ledgerpulse.core.auth.domain.UserStatus;
import dev.ledgerpulse.core.auth.service.AdminUserService;
import dev.ledgerpulse.core.web.CorrelationIdFilter;
import dev.ledgerpulse.core.web.PageResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@Validated
@RestController
@RequestMapping("/api/v1/admin/users")
public class AdminUserController {

    private final AdminUserService adminUserService;

    public AdminUserController(AdminUserService adminUserService) {
        this.adminUserService = adminUserService;
    }

    @GetMapping
    @PreAuthorize("hasRole('ADMIN')")
    public PageResponse<OperatorUserResponse> listUsers(
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size,
            @RequestParam(required = false) UserRole role,
            @RequestParam(required = false) UserStatus status
    ) {
        return adminUserService.listUsers(role, status, page, size);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasRole('ADMIN')")
    public OperatorUserResponse createUser(
            @Valid @RequestBody CreateOperatorUserRequest request,
            HttpServletRequest httpRequest
    ) {
        return adminUserService.createUser(request, CorrelationIdFilter.resolveCorrelationId(httpRequest));
    }

    @PatchMapping("/{userId}/role")
    @PreAuthorize("hasRole('ADMIN')")
    public OperatorUserResponse updateUserRole(
            @PathVariable UUID userId,
            @Valid @RequestBody UpdateOperatorRoleRequest request,
            Authentication authentication,
            HttpServletRequest httpRequest
    ) {
        return adminUserService.updateUserRole(
                userId,
                request,
                authentication,
                CorrelationIdFilter.resolveCorrelationId(httpRequest)
        );
    }

    @PatchMapping("/{userId}/status")
    @PreAuthorize("hasRole('ADMIN')")
    public OperatorUserResponse updateUserStatus(
            @PathVariable UUID userId,
            @Valid @RequestBody UpdateOperatorStatusRequest request,
            Authentication authentication,
            HttpServletRequest httpRequest
    ) {
        return adminUserService.updateUserStatus(
                userId,
                request,
                authentication,
                CorrelationIdFilter.resolveCorrelationId(httpRequest)
        );
    }
}
