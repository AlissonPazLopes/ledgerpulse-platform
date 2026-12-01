package dev.ledgerpulse.core.auth.api;

import dev.ledgerpulse.core.auth.domain.MerchantStatus;
import dev.ledgerpulse.core.auth.service.AdminMerchantService;
import dev.ledgerpulse.core.web.CorrelationIdFilter;
import dev.ledgerpulse.core.web.PageResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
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
@RequestMapping("/api/v1/admin/merchants")
public class AdminMerchantController {

    private final AdminMerchantService adminMerchantService;

    public AdminMerchantController(AdminMerchantService adminMerchantService) {
        this.adminMerchantService = adminMerchantService;
    }

    @GetMapping
    @PreAuthorize("hasRole('ADMIN')")
    public PageResponse<MerchantAdminResponse> listMerchants(
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size,
            @RequestParam(required = false) MerchantStatus status
    ) {
        return adminMerchantService.listMerchants(status, page, size);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasRole('ADMIN')")
    public CreateMerchantResponse createMerchant(
            @Valid @RequestBody CreateMerchantRequest request,
            HttpServletRequest httpRequest
    ) {
        return adminMerchantService.createMerchant(request, CorrelationIdFilter.resolveCorrelationId(httpRequest));
    }

    @PatchMapping("/{merchantId}/status")
    @PreAuthorize("hasRole('ADMIN')")
    public MerchantAdminResponse updateMerchantStatus(
            @PathVariable UUID merchantId,
            @Valid @RequestBody UpdateMerchantStatusRequest request,
            HttpServletRequest httpRequest
    ) {
        return adminMerchantService.updateMerchantStatus(
                merchantId,
                request,
                CorrelationIdFilter.resolveCorrelationId(httpRequest)
        );
    }

    @PostMapping("/{merchantId}/rotate-api-key")
    @PreAuthorize("hasRole('ADMIN')")
    public RotateMerchantApiKeyResponse rotateApiKey(
            @PathVariable UUID merchantId,
            HttpServletRequest httpRequest
    ) {
        return adminMerchantService.rotateApiKey(merchantId, CorrelationIdFilter.resolveCorrelationId(httpRequest));
    }
}
