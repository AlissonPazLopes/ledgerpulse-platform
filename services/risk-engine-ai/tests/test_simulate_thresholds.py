import re
import uuid

from fastapi.testclient import TestClient

from app.main import app
from app.schemas import RiskRulesCatalogResponse, RiskThresholdSimulationResponse

client = TestClient(app)


def _sample_item(
    *,
    amount_cents: int,
    payment_method: str = "CARD",
    ip_country: str = "BR",
    velocity_1h: int = 1,
    hour_of_day: int = 14,
    account_age_days: int = 180,
) -> dict[str, object]:
    return {
        "payment_id": str(uuid.uuid4()),
        "merchant_id": "7b92c3e0-1f42-4876-a1e2-901283471234",
        "payer_id": "payer-sim-01",
        "amount_cents": amount_cents,
        "payment_method": payment_method,
        "ip_country": ip_country,
        "velocity_1h": velocity_1h,
        "hour_of_day": hour_of_day,
        "account_age_days": account_age_days,
    }


def _extract_simulation_metric(metrics_body: str) -> int:
    match = re.search(
        r"^risk_threshold_simulations_total\s+(\d+)$",
        metrics_body,
        flags=re.MULTILINE,
    )
    assert match is not None, "Missing risk_threshold_simulations_total in /metrics output"
    return int(match.group(1))


def test_simulate_thresholds_computes_what_if_deltas_without_mutating_globals() -> None:
    before_count = _extract_simulation_metric(client.get("/metrics").text)

    low_risk = _sample_item(amount_cents=15_000, payment_method="PIX")
    night_risk = _sample_item(
        amount_cents=65_000,
        payment_method="CARD",
        ip_country="BR",
        velocity_1h=2,
        hour_of_day=3,
        account_age_days=45,
    )
    high_risk = _sample_item(
        amount_cents=120_000,
        payment_method="CARD",
        ip_country="US",
        velocity_1h=6,
        hour_of_day=2,
        account_age_days=5,
    )

    night_score = client.post("/v1/risk/evaluate", json=night_risk).json()["risk_score"]
    assert 45 <= night_score < 75

    response = client.post(
        "/v1/risk/simulate-thresholds",
        headers={"X-Correlation-Id": str(uuid.uuid4())},
        json={
            "review_threshold": 30,
            "block_threshold": max(31, night_score),
            "items": [low_risk, night_risk, high_risk],
        },
    )
    assert response.status_code == 200
    sim = RiskThresholdSimulationResponse.model_validate(response.json())

    assert sim.total == 3
    assert sim.current_policy.review_threshold == 45
    assert sim.current_policy.block_threshold == 75
    assert sim.current_policy.approve_count == 1
    assert sim.current_policy.review_count == 1
    assert sim.current_policy.block_count == 1

    assert sim.candidate_policy.approve_count == 1
    assert sim.candidate_policy.review_count == 0
    assert sim.candidate_policy.block_count == 2
    assert sim.delta.approve_delta == 0
    assert sim.delta.review_delta == -1
    assert sim.delta.block_delta == 1
    assert sim.changed_decisions_count == 1

    # Baseline simulation with current thresholds produces 0 changes
    baseline_resp = client.post(
        "/v1/risk/simulate-thresholds",
        json={
            "review_threshold": 45,
            "block_threshold": 75,
            "items": [low_risk, night_risk, high_risk],
        },
    )
    assert baseline_resp.status_code == 200
    baseline = RiskThresholdSimulationResponse.model_validate(baseline_resp.json())
    assert baseline.changed_decisions_count == 0
    assert baseline.delta.approve_delta == 0
    assert baseline.delta.review_delta == 0
    assert baseline.delta.block_delta == 0

    # Global thresholds in GET /v1/risk/rules must remain unchanged
    catalog = RiskRulesCatalogResponse.model_validate(client.get("/v1/risk/rules").json())
    assert catalog.review_threshold == 45
    assert catalog.block_threshold == 75

    after_count = _extract_simulation_metric(client.get("/metrics").text)
    assert after_count == before_count + 2


def test_simulate_thresholds_rejects_invalid_thresholds_or_non_int_inputs() -> None:
    valid_item = _sample_item(amount_cents=15_000)

    # block_threshold <= review_threshold
    assert (
        client.post(
            "/v1/risk/simulate-thresholds",
            json={"review_threshold": 60, "block_threshold": 60, "items": [valid_item]},
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/v1/risk/simulate-thresholds",
            json={"review_threshold": 70, "block_threshold": 65, "items": [valid_item]},
        ).status_code
        == 422
    )

    # Out of range review_threshold / block_threshold
    assert (
        client.post(
            "/v1/risk/simulate-thresholds",
            json={"review_threshold": 0, "block_threshold": 75, "items": [valid_item]},
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/v1/risk/simulate-thresholds",
            json={"review_threshold": 45, "block_threshold": 100, "items": [valid_item]},
        ).status_code
        == 422
    )

    # float / bool rejected strictly
    assert (
        client.post(
            "/v1/risk/simulate-thresholds",
            json={"review_threshold": 45.5, "block_threshold": 75, "items": [valid_item]},
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/v1/risk/simulate-thresholds",
            json={"review_threshold": True, "block_threshold": 75, "items": [valid_item]},
        ).status_code
        == 422
    )

    # Empty or > 50 items
    assert (
        client.post(
            "/v1/risk/simulate-thresholds",
            json={"review_threshold": 45, "block_threshold": 75, "items": []},
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/v1/risk/simulate-thresholds",
            json={
                "review_threshold": 45,
                "block_threshold": 75,
                "items": [_sample_item(amount_cents=15_000) for _ in range(51)],
            },
        ).status_code
        == 422
    )
