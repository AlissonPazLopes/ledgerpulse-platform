import logging
import threading
import time

from fastapi import APIRouter, Header, Response

from app.config import ALGORITHM_NAME, BLOCK_THRESHOLD, REVIEW_THRESHOLD
from app.ml.baseline import compute_feature_drift
from app.ml.model_loader import load_model_bundle
from app.schemas import (
    ModelInfoResponse,
    PolicyThresholdDelta,
    PolicyThresholdDistribution,
    RiskBatchEvaluateRequest,
    RiskBatchEvaluateResponse,
    RiskDecisionCode,
    RiskDriftCheckRequest,
    RiskDriftCheckResponse,
    RiskEvaluateRequest,
    RiskEvaluateResponse,
    RiskExplainResponse,
    RiskHealthResponse,
    RiskRulesCatalogResponse,
    RiskThresholdSimulationRequest,
    RiskThresholdSimulationResponse,
)
from app.scoring.engine import explain_payment_risk, score_payment_risk
from app.scoring.rules import get_rule_catalog

logger = logging.getLogger("risk-engine-ai")
router = APIRouter()

_METRICS_LOCK = threading.Lock()
_DECISION_COUNTS: dict[str, int] = {
    "APPROVE": 0,
    "REVIEW": 0,
    "BLOCK": 0,
}
_BATCH_EVALUATION_COUNT = 0
_EXPLAIN_COUNT = 0
_THRESHOLD_SIMULATION_COUNT = 0
_DRIFT_SEVERITY_COUNTS: dict[str, int] = {
    "LOW": 0,
    "MEDIUM": 0,
    "HIGH": 0,
}
_HISTOGRAM_BUCKETS: tuple[tuple[str, float], ...] = (
    ("0.005", 0.005),
    ("0.01", 0.01),
    ("0.025", 0.025),
    ("0.05", 0.05),
    ("0.1", 0.1),
    ("0.25", 0.25),
    ("0.5", 0.5),
    ("1.0", 1.0),
)
_LATENCY_BUCKET_COUNTS: dict[str, int] = {label: 0 for label, _ in _HISTOGRAM_BUCKETS}
_LATENCY_SUM_SECONDS = 0.0
_LATENCY_COUNT = 0


def _record_evaluation_metrics(decision: str, elapsed_seconds: float) -> None:
    global _LATENCY_SUM_SECONDS, _LATENCY_COUNT
    with _METRICS_LOCK:
        _DECISION_COUNTS[decision] = _DECISION_COUNTS.get(decision, 0) + 1
        _LATENCY_SUM_SECONDS += elapsed_seconds
        _LATENCY_COUNT += 1
        for label, upper_bound in _HISTOGRAM_BUCKETS:
            if elapsed_seconds <= upper_bound:
                _LATENCY_BUCKET_COUNTS[label] += 1


def _record_batch_evaluation_metric() -> None:
    global _BATCH_EVALUATION_COUNT
    with _METRICS_LOCK:
        _BATCH_EVALUATION_COUNT += 1


def _record_explain_metric() -> None:
    global _EXPLAIN_COUNT
    with _METRICS_LOCK:
        _EXPLAIN_COUNT += 1


def _record_threshold_simulation_metric() -> None:
    global _THRESHOLD_SIMULATION_COUNT
    with _METRICS_LOCK:
        _THRESHOLD_SIMULATION_COUNT += 1


def _record_drift_check_metric(severity: str) -> None:
    with _METRICS_LOCK:
        _DRIFT_SEVERITY_COUNTS[severity] = _DRIFT_SEVERITY_COUNTS.get(severity, 0) + 1


def _classify_score(
    score: int,
    review_threshold: int,
    block_threshold: int,
) -> RiskDecisionCode:
    if score >= block_threshold:
        return "BLOCK"
    if score >= review_threshold:
        return "REVIEW"
    return "APPROVE"


@router.get("/health", response_model=RiskHealthResponse, tags=["Health"])
def get_health() -> RiskHealthResponse:
    bundle = load_model_bundle()
    return RiskHealthResponse(
        status="ok",
        modelLoaded=bundle.loaded,
        modelVersion=str(bundle.metadata["modelVersion"]),
    )


@router.get("/v1/risk/model-info", response_model=ModelInfoResponse, tags=["Risk"])
def get_model_info() -> ModelInfoResponse:
    bundle = load_model_bundle()
    return ModelInfoResponse(**bundle.metadata)


@router.get("/v1/risk/rules", response_model=RiskRulesCatalogResponse, tags=["Risk"])
def get_risk_rules() -> RiskRulesCatalogResponse:
    bundle = load_model_bundle()
    return RiskRulesCatalogResponse(
        model_version=str(bundle.metadata["modelVersion"]),
        algorithm=str(bundle.metadata.get("algorithm", ALGORITHM_NAME)),
        review_threshold=REVIEW_THRESHOLD,
        block_threshold=BLOCK_THRESHOLD,
        rules=get_rule_catalog(),
    )


@router.post("/v1/risk/evaluate", response_model=RiskEvaluateResponse, tags=["Risk"])
def evaluate_risk(
    payload: RiskEvaluateRequest,
    x_correlation_id: str | None = Header(default=None, alias="X-Correlation-Id"),
) -> RiskEvaluateResponse:
    start = time.perf_counter()
    bundle = load_model_bundle()
    result = score_payment_risk(payload, bundle)
    elapsed = time.perf_counter() - start
    _record_evaluation_metrics(result.decision, elapsed)
    logger.info(
        "Evaluated payment_id=%s decision=%s risk_score=%d correlationId=%s",
        payload.payment_id,
        result.decision,
        result.risk_score,
        x_correlation_id or "",
    )
    return result


@router.post("/v1/risk/evaluate/batch", response_model=RiskBatchEvaluateResponse, tags=["Risk"])
def evaluate_risk_batch(
    payload: RiskBatchEvaluateRequest,
    x_correlation_id: str | None = Header(default=None, alias="X-Correlation-Id"),
) -> RiskBatchEvaluateResponse:
    bundle = load_model_bundle()
    results: list[RiskEvaluateResponse] = []
    approve_count = 0
    review_count = 0
    block_count = 0
    total_score = 0
    max_score = 0

    for item in payload.items:
        item_start = time.perf_counter()
        result = score_payment_risk(item, bundle)
        item_elapsed = time.perf_counter() - item_start
        _record_evaluation_metrics(result.decision, item_elapsed)
        results.append(result)

        total_score += result.risk_score
        if result.risk_score > max_score:
            max_score = result.risk_score
        if result.decision == "APPROVE":
            approve_count += 1
        elif result.decision == "REVIEW":
            review_count += 1
        else:
            block_count += 1

    _record_batch_evaluation_metric()
    total = len(results)
    avg_score = round(total_score / total, 2)
    logger.info(
        "Evaluated risk batch total=%d approve=%d review=%d block=%d max_score=%d correlationId=%s",
        total,
        approve_count,
        review_count,
        block_count,
        max_score,
        x_correlation_id or "",
    )
    return RiskBatchEvaluateResponse(
        total=total,
        approve_count=approve_count,
        review_count=review_count,
        block_count=block_count,
        avg_risk_score=avg_score,
        max_risk_score=max_score,
        model_version=str(bundle.metadata["modelVersion"]),
        results=results,
    )


@router.post("/v1/risk/explain", response_model=RiskExplainResponse, tags=["Risk"])
def explain_risk(
    payload: RiskEvaluateRequest,
    x_correlation_id: str | None = Header(default=None, alias="X-Correlation-Id"),
) -> RiskExplainResponse:
    bundle = load_model_bundle()
    result = explain_payment_risk(payload, bundle)
    _record_explain_metric()
    logger.info(
        "Explained payment_id=%s decision=%s risk_score=%d rules=%d correlationId=%s",
        payload.payment_id,
        result.decision,
        result.risk_score,
        len(result.triggered_rules),
        x_correlation_id or "",
    )
    return result


@router.post(
    "/v1/risk/simulate-thresholds",
    response_model=RiskThresholdSimulationResponse,
    tags=["Risk"],
)
def simulate_thresholds(
    payload: RiskThresholdSimulationRequest,
    x_correlation_id: str | None = Header(default=None, alias="X-Correlation-Id"),
) -> RiskThresholdSimulationResponse:
    bundle = load_model_bundle()
    current_counts: dict[RiskDecisionCode, int] = {"APPROVE": 0, "REVIEW": 0, "BLOCK": 0}
    candidate_counts: dict[RiskDecisionCode, int] = {"APPROVE": 0, "REVIEW": 0, "BLOCK": 0}
    changed_decisions_count = 0

    for item in payload.items:
        scored = score_payment_risk(item, bundle)
        current_decision = _classify_score(scored.risk_score, REVIEW_THRESHOLD, BLOCK_THRESHOLD)
        candidate_decision = _classify_score(
            scored.risk_score,
            payload.review_threshold,
            payload.block_threshold,
        )
        current_counts[current_decision] += 1
        candidate_counts[candidate_decision] += 1
        if current_decision != candidate_decision:
            changed_decisions_count += 1

    _record_threshold_simulation_metric()
    logger.info(
        "Simulated thresholds review=%d block=%d total=%d changed=%d correlationId=%s",
        payload.review_threshold,
        payload.block_threshold,
        len(payload.items),
        changed_decisions_count,
        x_correlation_id or "",
    )
    return RiskThresholdSimulationResponse(
        total=len(payload.items),
        model_version=str(bundle.metadata["modelVersion"]),
        current_policy=PolicyThresholdDistribution(
            review_threshold=REVIEW_THRESHOLD,
            block_threshold=BLOCK_THRESHOLD,
            approve_count=current_counts["APPROVE"],
            review_count=current_counts["REVIEW"],
            block_count=current_counts["BLOCK"],
        ),
        candidate_policy=PolicyThresholdDistribution(
            review_threshold=payload.review_threshold,
            block_threshold=payload.block_threshold,
            approve_count=candidate_counts["APPROVE"],
            review_count=candidate_counts["REVIEW"],
            block_count=candidate_counts["BLOCK"],
        ),
        delta=PolicyThresholdDelta(
            approve_delta=candidate_counts["APPROVE"] - current_counts["APPROVE"],
            review_delta=candidate_counts["REVIEW"] - current_counts["REVIEW"],
            block_delta=candidate_counts["BLOCK"] - current_counts["BLOCK"],
        ),
        changed_decisions_count=changed_decisions_count,
    )


@router.post("/v1/risk/drift-check", response_model=RiskDriftCheckResponse, tags=["Risk"])
def check_feature_drift(
    payload: RiskDriftCheckRequest,
    x_correlation_id: str | None = Header(default=None, alias="X-Correlation-Id"),
) -> RiskDriftCheckResponse:
    bundle = load_model_bundle()
    drift_detected, overall_severity, feature_metrics = compute_feature_drift(payload.items)
    _record_drift_check_metric(overall_severity)
    logger.info(
        "Checked feature drift sample_size=%d drift_detected=%s severity=%s correlationId=%s",
        len(payload.items),
        drift_detected,
        overall_severity,
        x_correlation_id or "",
    )
    return RiskDriftCheckResponse(
        sample_size=len(payload.items),
        model_version=str(bundle.metadata["modelVersion"]),
        drift_detected=drift_detected,
        overall_severity=overall_severity,
        feature_metrics=feature_metrics,
    )


@router.get("/metrics", tags=["Observability"])
def get_metrics() -> Response:
    bundle = load_model_bundle()
    with _METRICS_LOCK:
        counts = dict(_DECISION_COUNTS)
        batch_count = _BATCH_EVALUATION_COUNT
        explain_count = _EXPLAIN_COUNT
        simulation_count = _THRESHOLD_SIMULATION_COUNT
        drift_counts = dict(_DRIFT_SEVERITY_COUNTS)
        bucket_counts = dict(_LATENCY_BUCKET_COUNTS)
        latency_sum = _LATENCY_SUM_SECONDS
        latency_count = _LATENCY_COUNT

    lines = [
        "# HELP risk_model_loaded Whether the ML fraud model bundle is loaded",
        "# TYPE risk_model_loaded gauge",
        f"risk_model_loaded {1 if bundle.loaded else 0}",
        "# HELP risk_evaluation_total Total risk evaluations by decision",
        "# TYPE risk_evaluation_total counter",
    ]
    for decision, count in counts.items():
        lines.append(f'risk_evaluation_total{{decision="{decision}"}} {count}')

    lines.extend([
        "# HELP risk_batch_evaluation_total Total batch risk evaluation requests",
        "# TYPE risk_batch_evaluation_total counter",
        f"risk_batch_evaluation_total {batch_count}",
        "# HELP risk_explain_total Total fraud risk explainability requests",
        "# TYPE risk_explain_total counter",
        f"risk_explain_total {explain_count}",
        "# HELP risk_threshold_simulations_total Total what-if threshold simulation requests",
        "# TYPE risk_threshold_simulations_total counter",
        f"risk_threshold_simulations_total {simulation_count}",
        "# HELP risk_drift_checks_total Total feature drift checks by severity",
        "# TYPE risk_drift_checks_total counter",
    ])
    for severity, count in drift_counts.items():
        lines.append(f'risk_drift_checks_total{{severity="{severity}"}} {count}')
    lines.extend([
        "# HELP risk_evaluation_latency_seconds Risk evaluation duration histogram",
        "# TYPE risk_evaluation_latency_seconds histogram",
    ])
    for label, _ in _HISTOGRAM_BUCKETS:
        lines.append(
            f'risk_evaluation_latency_seconds_bucket{{le="{label}"}} {bucket_counts[label]}'
        )
    lines.extend([
        f'risk_evaluation_latency_seconds_bucket{{le="+Inf"}} {latency_count}',
        f"risk_evaluation_latency_seconds_sum {latency_sum:.6f}",
        f"risk_evaluation_latency_seconds_count {latency_count}",
    ])
    return Response(
        content="\n".join(lines) + "\n",
        media_type="text/plain; version=0.0.4; charset=utf-8",
    )
