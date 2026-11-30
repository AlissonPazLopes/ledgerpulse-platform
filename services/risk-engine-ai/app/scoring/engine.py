from dataclasses import dataclass

from app.config import BLOCK_THRESHOLD, REVIEW_THRESHOLD
from app.ml.dataset import extract_feature_vector
from app.ml.model_loader import LoadedModelBundle
from app.schemas import (
    ReasonCode,
    RiskDecisionCode,
    RiskEvaluateRequest,
    RiskEvaluateResponse,
    RiskExplainFeatureValues,
    RiskExplainResponse,
    TriggeredRuleDetail,
)
from app.scoring.rules import evaluate_deterministic_rules, get_rule_catalog

_RULE_CATALOG_BY_CODE = {rule.code: rule for rule in get_rule_catalog()}


@dataclass(frozen=True)
class _RiskBreakdown:
    risk_score: int
    decision: RiskDecisionCode
    reason_codes: list[ReasonCode]
    model_version: str
    random_forest_fraud_probability: float
    random_forest_points: int
    isolation_forest_anomaly: bool
    isolation_forest_points: int
    deterministic_rules_boost: int
    triggered_rules: list[TriggeredRuleDetail]
    feature_values: RiskExplainFeatureValues


def _compute_risk_breakdown(
    request: RiskEvaluateRequest,
    bundle: LoadedModelBundle,
) -> _RiskBreakdown:
    features = extract_feature_vector(request)
    rf_fraud_prob = float(bundle.random_forest.predict_proba(features)[0][1])
    iso_prediction = int(bundle.isolation_forest.predict(features)[0])

    rf_points = round(rf_fraud_prob * 45)
    iso_anomaly = iso_prediction == -1
    iso_points = 15 if iso_anomaly else 0

    rules_result = evaluate_deterministic_rules(request)
    total_score = min(100, max(0, rf_points + iso_points + rules_result.score_boost))

    reason_codes: list[ReasonCode] = list(rules_result.reason_codes)
    if iso_anomaly:
        reason_codes.append("ML_ANOMALY_DETECTED")
    if rf_fraud_prob >= 0.60:
        reason_codes.append("ML_HIGH_FRAUD_PROBABILITY")

    decision: RiskDecisionCode
    if total_score >= BLOCK_THRESHOLD:
        decision = "BLOCK"
    elif total_score >= REVIEW_THRESHOLD:
        decision = "REVIEW"
    else:
        decision = "APPROVE"

    triggered_rules: list[TriggeredRuleDetail] = []
    for code in rules_result.reason_codes:
        rule_def = _RULE_CATALOG_BY_CODE[code]
        triggered_rules.append(
            TriggeredRuleDetail(
                code=rule_def.code,
                score_boost=rule_def.score_boost,
                description=rule_def.description,
            )
        )

    row = features[0]
    feature_values = RiskExplainFeatureValues(
        amount_cents=int(row[0]),
        velocity_1h=int(row[1]),
        hour_of_day=int(row[2]),
        account_age_days=int(row[3]),
        payment_method_code=int(row[4]),
        is_foreign_ip=int(row[5]),
    )

    return _RiskBreakdown(
        risk_score=total_score,
        decision=decision,
        reason_codes=reason_codes,
        model_version=str(bundle.metadata["modelVersion"]),
        random_forest_fraud_probability=round(min(1.0, max(0.0, rf_fraud_prob)), 4),
        random_forest_points=rf_points,
        isolation_forest_anomaly=iso_anomaly,
        isolation_forest_points=iso_points,
        deterministic_rules_boost=rules_result.score_boost,
        triggered_rules=triggered_rules,
        feature_values=feature_values,
    )


def score_payment_risk(
    request: RiskEvaluateRequest,
    bundle: LoadedModelBundle,
) -> RiskEvaluateResponse:
    """Combine ML signals (IsolationForest + RandomForest) and deterministic rules into 0..100."""
    breakdown = _compute_risk_breakdown(request, bundle)
    return RiskEvaluateResponse(
        risk_score=breakdown.risk_score,
        decision=breakdown.decision,
        reason_codes=breakdown.reason_codes,
        model_version=breakdown.model_version,
    )


def explain_payment_risk(
    request: RiskEvaluateRequest,
    bundle: LoadedModelBundle,
) -> RiskExplainResponse:
    """Return full fraud scoring decomposition (ML points, triggered rules and feature values)."""
    breakdown = _compute_risk_breakdown(request, bundle)
    return RiskExplainResponse(
        risk_score=breakdown.risk_score,
        decision=breakdown.decision,
        reason_codes=breakdown.reason_codes,
        model_version=breakdown.model_version,
        review_threshold=REVIEW_THRESHOLD,
        block_threshold=BLOCK_THRESHOLD,
        random_forest_fraud_probability=breakdown.random_forest_fraud_probability,
        random_forest_points=breakdown.random_forest_points,
        isolation_forest_anomaly=breakdown.isolation_forest_anomaly,
        isolation_forest_points=breakdown.isolation_forest_points,
        deterministic_rules_boost=breakdown.deterministic_rules_boost,
        triggered_rules=breakdown.triggered_rules,
        feature_values=breakdown.feature_values,
    )
