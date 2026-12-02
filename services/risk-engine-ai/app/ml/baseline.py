from dataclasses import dataclass

from app.schemas import DriftSeverityCode, FeatureDriftMetric, RiskEvaluateRequest

DRIFT_SHIFT_THRESHOLD = 1.5
HIGH_SEVERITY_MIN_DRIFTED_FEATURES = 3
HIGH_SEVERITY_MAX_SHIFT_THRESHOLD = 2.5


@dataclass(frozen=True)
class FeatureBaseline:
    feature: str
    baseline_mean: float
    baseline_std: float


TRAINING_FEATURE_BASELINES: tuple[FeatureBaseline, ...] = (
    FeatureBaseline("amount_cents", 48_500.0, 48_500.0),
    FeatureBaseline("velocity_1h", 1.6, 2.23),
    FeatureBaseline("account_age_days", 210.0, 135.0),
    FeatureBaseline("foreign_ip_rate", 0.03, 0.247),
    FeatureBaseline("night_tx_rate", 0.12, 0.325),
)


def compute_feature_drift(
    items: list[RiskEvaluateRequest],
) -> tuple[bool, DriftSeverityCode, list[FeatureDriftMetric]]:
    """Compare observed batch feature means against the synthetic training baseline."""
    sample_size = len(items)
    if sample_size == 0:
        raise ValueError("items must contain at least one transaction")

    observed_means: dict[str, float] = {
        "amount_cents": sum(item.amount_cents for item in items) / sample_size,
        "velocity_1h": sum(item.velocity_1h for item in items) / sample_size,
        "account_age_days": sum(item.account_age_days for item in items) / sample_size,
        "foreign_ip_rate": sum(1 for item in items if item.ip_country != "BR") / sample_size,
        "night_tx_rate": sum(1 for item in items if 0 <= item.hour_of_day <= 5) / sample_size,
    }

    metrics: list[FeatureDriftMetric] = []
    drifted_count = 0
    max_shift = 0.0

    for baseline in TRAINING_FEATURE_BASELINES:
        observed_mean = round(observed_means[baseline.feature], 4)
        shift_score = round(
            abs(observed_mean - baseline.baseline_mean) / max(baseline.baseline_std, 1e-6),
            2,
        )
        drifted = shift_score >= DRIFT_SHIFT_THRESHOLD
        if drifted:
            drifted_count += 1
        if shift_score > max_shift:
            max_shift = shift_score

        metrics.append(
            FeatureDriftMetric(
                feature=baseline.feature,
                baseline_mean=baseline.baseline_mean,
                observed_mean=observed_mean,
                shift_score=shift_score,
                drifted=drifted,
            )
        )

    drift_detected = drifted_count > 0
    if (
        drifted_count >= HIGH_SEVERITY_MIN_DRIFTED_FEATURES
        or max_shift >= HIGH_SEVERITY_MAX_SHIFT_THRESHOLD
    ):
        overall_severity: DriftSeverityCode = "HIGH"
    elif drift_detected:
        overall_severity = "MEDIUM"
    else:
        overall_severity = "LOW"

    return drift_detected, overall_severity, metrics
