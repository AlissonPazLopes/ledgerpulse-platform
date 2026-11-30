import re
import uuid

from fastapi.testclient import TestClient

from app.main import app
from app.schemas import RiskBatchEvaluateResponse, RiskRulesCatalogResponse

client = TestClient(app)


def _sample_item(
    *,
    amount_cents: int = 15_000,
    ip_country: str = "BR",
    velocity_1h: int = 1,
    hour_of_day: int = 14,
    account_age_days: int = 180,
) -> dict[str, object]:
    return {
        "payment_id": str(uuid.uuid4()),
        "merchant_id": "7b92c3e0-1f42-4876-a1e2-901283471234",
        "payer_id": "payer-batch-01",
        "amount_cents": amount_cents,
        "payment_method": "CARD",
        "ip_country": ip_country,
        "velocity_1h": velocity_1h,
        "hour_of_day": hour_of_day,
        "account_age_days": account_age_days,
    }


def _extract_batch_metric(metrics_body: str) -> int:
    match = re.search(r"^risk_batch_evaluation_total\s+(\d+)$", metrics_body, flags=re.MULTILINE)
    assert match is not None, "Missing risk_batch_evaluation_total metric in /metrics output"
    return int(match.group(1))


def test_get_risk_rules_exposes_catalog_in_snake_case() -> None:
    response = client.get("/v1/risk/rules")
    assert response.status_code == 200
    body = response.json()
    catalog = RiskRulesCatalogResponse.model_validate(body)

    assert catalog.model_version == "v1.0.0"
    assert catalog.algorithm == "Hybrid(IsolationForest+RandomForest+Rules)"
    assert catalog.review_threshold == 45
    assert catalog.block_threshold == 75
    assert [rule.code for rule in catalog.rules] == [
        "VELOCITY_SPIKE",
        "HIGH_TICKET_NEW_ACCOUNT",
        "NIGHT_ANOMALY",
        "FOREIGN_IP_HIGH_AMOUNT",
    ]
    assert [rule.score_boost for rule in catalog.rules] == [30, 30, 22, 25]


def test_evaluate_batch_scores_items_aggregates_and_records_metrics() -> None:
    before_metrics = client.get("/metrics").text
    before_batch_count = _extract_batch_metric(before_metrics)

    correlation_id = str(uuid.uuid4())
    response = client.post(
        "/v1/risk/evaluate/batch",
        headers={"X-Correlation-Id": correlation_id},
        json={
            "items": [
                _sample_item(
                    amount_cents=15_000,
                    ip_country="BR",
                    velocity_1h=1,
                    hour_of_day=14,
                    account_age_days=180,
                ),
                _sample_item(
                    amount_cents=120_000,
                    ip_country="US",
                    velocity_1h=6,
                    hour_of_day=2,
                    account_age_days=5,
                ),
            ]
        },
    )
    assert response.status_code == 200
    parsed = RiskBatchEvaluateResponse.model_validate(response.json())

    assert parsed.total == 2
    assert parsed.approve_count + parsed.review_count + parsed.block_count == 2
    assert parsed.approve_count == 1
    assert parsed.block_count == 1
    assert parsed.max_risk_score == max(r.risk_score for r in parsed.results)
    expected_avg = round(sum(r.risk_score for r in parsed.results) / 2, 2)
    assert parsed.avg_risk_score == expected_avg
    assert "VELOCITY_SPIKE" in parsed.results[1].reason_codes
    assert "HIGH_TICKET_NEW_ACCOUNT" in parsed.results[1].reason_codes
    assert "NIGHT_ANOMALY" in parsed.results[1].reason_codes
    assert "FOREIGN_IP_HIGH_AMOUNT" in parsed.results[1].reason_codes

    after_metrics = client.get("/metrics").text
    assert _extract_batch_metric(after_metrics) == before_batch_count + 1
    assert 'risk_evaluation_total{decision="APPROVE"}' in after_metrics
    assert 'risk_evaluation_total{decision="BLOCK"}' in after_metrics


def test_evaluate_batch_rejects_empty_over_50_or_float_amount_cents() -> None:
    empty_resp = client.post("/v1/risk/evaluate/batch", json={"items": []})
    assert empty_resp.status_code == 422

    too_many_resp = client.post(
        "/v1/risk/evaluate/batch",
        json={"items": [_sample_item() for _ in range(51)]},
    )
    assert too_many_resp.status_code == 422

    float_amount = _sample_item()
    float_amount["amount_cents"] = 150.50
    float_resp = client.post("/v1/risk/evaluate/batch", json={"items": [float_amount]})
    assert float_resp.status_code == 422

    bool_amount = _sample_item()
    bool_amount["amount_cents"] = True
    bool_resp = client.post("/v1/risk/evaluate/batch", json={"items": [bool_amount]})
    assert bool_resp.status_code == 422
