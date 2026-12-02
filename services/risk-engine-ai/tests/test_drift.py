import re
import uuid

from fastapi.testclient import TestClient

from app.main import app
from app.schemas import RiskDriftCheckResponse

client = TestClient(app)


def _sample_item(
    *,
    amount_cents: int = 45_000,
    payment_method: str = "PIX",
    ip_country: str = "BR",
    velocity_1h: int = 1,
    hour_of_day: int = 14,
    account_age_days: int = 200,
) -> dict[str, object]:
    return {
        "payment_id": str(uuid.uuid4()),
        "merchant_id": "7b92c3e0-1f42-4876-a1e2-901283471234",
        "payer_id": "payer-drift-01",
        "amount_cents": amount_cents,
        "payment_method": payment_method,
        "ip_country": ip_country,
        "velocity_1h": velocity_1h,
        "hour_of_day": hour_of_day,
        "account_age_days": account_age_days,
    }


def _extract_drift_metric(metrics_body: str, severity: str) -> int:
    match = re.search(
        rf'^risk_drift_checks_total\{{severity="{severity}"\}}\s+(\d+)$',
        metrics_body,
        flags=re.MULTILINE,
    )
    assert match is not None, (
        f'Missing risk_drift_checks_total{{severity="{severity}"}} in /metrics'
    )
    return int(match.group(1))


def test_drift_check_reports_low_medium_high_and_updates_metrics() -> None:
    initial_metrics = client.get("/metrics").text
    low_before = _extract_drift_metric(initial_metrics, "LOW")
    medium_before = _extract_drift_metric(initial_metrics, "MEDIUM")
    high_before = _extract_drift_metric(initial_metrics, "HIGH")

    # 1. LOW severity (baseline-aligned batch)
    low_items = [_sample_item() for _ in range(6)]
    low_resp = client.post(
        "/v1/risk/drift-check",
        headers={"X-Correlation-Id": str(uuid.uuid4())},
        json={"items": low_items},
    )
    assert low_resp.status_code == 200
    low_parsed = RiskDriftCheckResponse.model_validate(low_resp.json())
    assert low_parsed.sample_size == 6
    assert low_parsed.drift_detected is False
    assert low_parsed.overall_severity == "LOW"
    assert [m.feature for m in low_parsed.feature_metrics] == [
        "amount_cents",
        "velocity_1h",
        "account_age_days",
        "foreign_ip_rate",
        "night_tx_rate",
    ]
    assert all(m.drifted is False for m in low_parsed.feature_metrics)

    # 2. MEDIUM severity (single moderately shifted feature: velocity_1h = 5)
    medium_items = [_sample_item(velocity_1h=5) for _ in range(5)]
    medium_resp = client.post("/v1/risk/drift-check", json={"items": medium_items})
    assert medium_resp.status_code == 200
    medium_parsed = RiskDriftCheckResponse.model_validate(medium_resp.json())
    assert medium_parsed.sample_size == 5
    assert medium_parsed.drift_detected is True
    assert medium_parsed.overall_severity == "MEDIUM"

    # 3. HIGH severity (multi-feature severe shift)
    high_items = [
        _sample_item(
            amount_cents=185_000,
            payment_method="CARD",
            ip_country="US",
            velocity_1h=7,
            hour_of_day=2,
            account_age_days=4,
        )
        for _ in range(10)
    ]
    high_resp = client.post("/v1/risk/drift-check", json={"items": high_items})
    assert high_resp.status_code == 200
    high_parsed = RiskDriftCheckResponse.model_validate(high_resp.json())
    assert high_parsed.sample_size == 10
    assert high_parsed.drift_detected is True
    assert high_parsed.overall_severity == "HIGH"
    assert all(m.drifted is True for m in high_parsed.feature_metrics)

    updated_metrics = client.get("/metrics").text
    assert _extract_drift_metric(updated_metrics, "LOW") == low_before + 1
    assert _extract_drift_metric(updated_metrics, "MEDIUM") == medium_before + 1
    assert _extract_drift_metric(updated_metrics, "HIGH") == high_before + 1


def test_drift_check_rejects_invalid_sample_sizes_and_types() -> None:
    too_few = client.post(
        "/v1/risk/drift-check",
        json={"items": [_sample_item() for _ in range(4)]},
    )
    assert too_few.status_code == 422

    too_many = client.post(
        "/v1/risk/drift-check",
        json={"items": [_sample_item() for _ in range(101)]},
    )
    assert too_many.status_code == 422

    float_amount = [_sample_item() for _ in range(5)]
    float_amount[0]["amount_cents"] = 199.95
    bad_amount_resp = client.post("/v1/risk/drift-check", json={"items": float_amount})
    assert bad_amount_resp.status_code == 422

    extra_field_resp = client.post(
        "/v1/risk/drift-check",
        json={"items": [_sample_item() for _ in range(5)], "unexpected": True},
    )
    assert extra_field_resp.status_code == 422
