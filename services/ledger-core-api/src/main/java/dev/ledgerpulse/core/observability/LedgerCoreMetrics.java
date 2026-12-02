package dev.ledgerpulse.core.observability;

import dev.ledgerpulse.core.dispute.domain.DisputeReasonCode;
import dev.ledgerpulse.core.ledger.domain.AccountStatus;
import dev.ledgerpulse.core.ledger.domain.AccountType;
import dev.ledgerpulse.core.payment.domain.PaymentMethod;
import dev.ledgerpulse.core.payment.domain.PaymentStatus;
import dev.ledgerpulse.core.payment.domain.RiskDecision;
import dev.ledgerpulse.core.payout.domain.PayoutMethod;
import dev.ledgerpulse.core.payout.domain.PayoutStatus;
import io.github.resilience4j.circuitbreaker.CircuitBreaker;
import io.github.resilience4j.circuitbreaker.CircuitBreakerRegistry;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import org.springframework.stereotype.Component;

import java.util.function.Supplier;

@Component
public class LedgerCoreMetrics {

    private static final String RISK_ENGINE_CB_NAME = "riskEngine";

    private final MeterRegistry meterRegistry;
    private final Timer riskEvaluationTimer;

    public LedgerCoreMetrics(
            MeterRegistry meterRegistry,
            CircuitBreakerRegistry circuitBreakerRegistry
    ) {
        this.meterRegistry = meterRegistry;
        this.riskEvaluationTimer = Timer.builder("risk_evaluation_latency")
                .description("Latency of risk-engine-ai evaluation calls")
                .publishPercentileHistogram(true)
                .register(meterRegistry);

        CircuitBreaker riskEngineBreaker = circuitBreakerRegistry.circuitBreaker(RISK_ENGINE_CB_NAME);
        Gauge.builder("circuit_breaker_state", riskEngineBreaker, LedgerCoreMetrics::mapCircuitBreakerState)
                .description("Resilience4j circuit breaker state (0=CLOSED, 1=OPEN, 2=HALF_OPEN, 3=OTHER)")
                .tag("name", RISK_ENGINE_CB_NAME)
                .register(meterRegistry);
    }

    public void recordPaymentProcessed(
            PaymentStatus status,
            PaymentMethod method,
            RiskDecision decision
    ) {
        String statusTag = status != null ? status.name() : "UNKNOWN";
        String methodTag = method != null ? method.name() : "UNKNOWN";
        String decisionTag = decision != null ? decision.name() : "UNKNOWN";

        Counter.builder("ledger_payments_total")
                .description("Total payments processed by status, method and risk decision")
                .tag("status", statusTag)
                .tag("method", methodTag)
                .tag("decision", decisionTag)
                .register(meterRegistry)
                .increment();
    }

    public void recordRefundProcessed(PaymentStatus resultingStatus) {
        String statusTag = resultingStatus != null ? resultingStatus.name() : "UNKNOWN";
        Counter.builder("ledger_refunds_total")
                .description("Total compensating refunds processed by resulting payment status")
                .tag("status", statusTag)
                .register(meterRegistry)
                .increment();
    }

    public void recordPayoutProcessed(PayoutMethod method, PayoutStatus status) {
        String methodTag = method != null ? method.name() : "UNKNOWN";
        String statusTag = status != null ? status.name() : "UNKNOWN";
        Counter.builder("ledger_payouts_total")
                .description("Total merchant/recipient payouts processed by method and status")
                .tag("method", methodTag)
                .tag("status", statusTag)
                .register(meterRegistry)
                .increment();
    }

    public void recordDisputeEvent(String action, DisputeReasonCode reasonCode) {
        String actionTag = action != null ? action : "unknown";
        String reasonTag = reasonCode != null ? reasonCode.name() : "UNKNOWN";
        Counter.builder("ledger_disputes_total")
                .description("Total dispute lifecycle events processed by action and reason")
                .tag("action", actionTag)
                .tag("reason", reasonTag)
                .register(meterRegistry)
                .increment();
    }

    public void recordTransferCompleted(AccountType sourceType, AccountType destinationType) {
        String sourceTag = sourceType != null ? sourceType.name() : "UNKNOWN";
        String destinationTag = destinationType != null ? destinationType.name() : "UNKNOWN";
        Counter.builder("ledger_transfers_total")
                .description("Total internal double-entry transfers completed by source and destination account type")
                .tag("sourceType", sourceTag)
                .tag("destinationType", destinationTag)
                .register(meterRegistry)
                .increment();
    }

    public void recordMerchantApiKeyRotation() {
        Counter.builder("ledger_merchant_api_key_rotations_total")
                .description("Total administrative merchant API key rotations")
                .register(meterRegistry)
                .increment();
    }

    public void recordAccountStatusChange(AccountStatus status) {
        String statusTag = status != null ? status.name() : "UNKNOWN";
        Counter.builder("ledger_account_status_changes_total")
                .description("Total administrative account status changes by resulting status")
                .tag("status", statusTag)
                .register(meterRegistry)
                .increment();
    }

    public void recordOutboxRequeue(String mode, int count) {
        String modeTag = mode != null ? mode : "unknown";
        Counter counter = Counter.builder("ledger_outbox_requeues_total")
                .description("Total failed transactional outbox events requeued for retry by mode")
                .tag("mode", modeTag)
                .register(meterRegistry);
        if (count > 0) {
            counter.increment(count);
        }
    }

    public void recordPaymentLinkCheckout(PaymentMethod method, PaymentStatus status) {
        String methodTag = method != null ? method.name() : "UNKNOWN";
        String statusTag = status != null ? status.name() : "UNKNOWN";
        Counter.builder("ledger_payment_link_checkouts_total")
                .description("Total checkouts executed via Hosted Payment Links by method and resulting payment status")
                .tag("method", methodTag)
                .tag("status", statusTag)
                .register(meterRegistry)
                .increment();
    }

    public <T> T recordRiskEvaluation(Supplier<T> evaluation) {
        Timer.Sample sample = Timer.start(meterRegistry);
        try {
            return evaluation.get();
        } finally {
            sample.stop(riskEvaluationTimer);
        }
    }

    static double mapCircuitBreakerState(CircuitBreaker circuitBreaker) {
        return switch (circuitBreaker.getState()) {
            case CLOSED -> 0.0;
            case OPEN -> 1.0;
            case HALF_OPEN -> 2.0;
            default -> 3.0;
        };
    }
}
