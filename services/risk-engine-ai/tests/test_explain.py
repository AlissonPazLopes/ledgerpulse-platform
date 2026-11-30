import re
import uuid

from fastapi.testclient import TestClient

from app.main import app
from app.schemas import RiskEvaluateResponse, RiskExplainResponse

client = TestClient(app)


def _extract_explain_metric(metrics_body: str) -> int:
    match = re.search(r"^risk_explain_total\s+(\d+)$", metrics_body, flags=re.MULTILINE)
    assert match is not None, "Missing risk_explain_total metric in /metrics output"
    return int(match.group(1))


def _payload(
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
        "payer_id": "payer-explain-01",
        "amount_cents": amount_cents,
        "payment_method": payment_method,
        "ip_country": ip_country,
        "velocity_1h": velocity_1h,
        "hour_of_day": hour_of_day,
        "account_age_days": account_age_days,
    }


def test_explain_matches_evaluate_and_exposes_decomposition_and_metrics() -> None:
    before_explain_count = _extract_explain_metric(client.get("/metrics").text)

    scenarios = [
        _payload(amount_cents=15_000, payment_method="PIX", ip_country="BR"),
        _payload(
            amount_cents=65_000,
            payment_method="CARD",
            ip_country="BR",
            velocity_1h=2,
            hour_of_day=3,
            account_age_days=45,
        ),
        _payload(
            amount_cents=120_000,
            payment_method="BOLETO",
            ip_country="US",
            velocity_1h=6,
            hour_of_day=2,
            account_age_days=5,
        ),
    ]

    for item in scenarios:
        eval_resp = client.post("/v1/risk/evaluate", json=item)
        assert eval_resp.status_code == 200
        evaluated = RiskEvaluateResponse.model_validate(eval_resp.json())

        explain_resp = client.post(
            "/v1/risk/explain",
            headers={"X-Correlation-Id": str(uuid.uuid4())},
            json=item,
        )
        assert explain_resp.status_code == 200
        explained = RiskExplainResponse.model_validate(explain_resp.json())

        assert explained.risk_score == evaluated.risk_score
        assert explained.decision == evaluated.decision
        assert explained.reason_codes == evaluated.reason_codes
        assert explained.model_version == evaluated.model_version
        assert explained.review_threshold == 45
        assert explained.block_threshold == 75
        expected_total = min(
            100,
            explained.random_forest_points
            + explained.isolation_forest_points
            + explained.deterministic_rules_boost,
        )
        assert explained.risk_score == expected_total
        assert explained.deterministic_rules_boost == sum(
            r.score_boost for r in explained.triggered_rules
        )

    # Verify specific feature mapping & triggered rule for foreign IP high-amount BOLETO scenario
    high_risk_explain = RiskExplainResponse.model_validate(
        client.post("/v1/risk/explain", json=scenarios[2]).json()
    )
    assert high_risk_explain.feature_values.amount_cents == 120_000
    assert high_risk_explain.feature_values.payment_method_code == 2
    assert high_risk_explain.feature_values.is_foreign_ip == 1
    assert [r.code for r in high_risk_explain.triggered_rules] == [
        "VELOCITY_SPIKE",
        "HIGH_TICKET_NEW_ACCOUNT",
        "NIGHT_ANOMALY",
        "FOREIGN_IP_HIGH_AMOUNT",
    ]

    after_explain_count = _extract_explain_metric(client.get("/metrics").text)
    assert after_explain_count == before_explain_count + 4


def test_explain_rejects_float_or_bool_amount_cents() -> None:
    float_payload = _payload(amount_cents=15_000)
    float_payload["amount_cents"] = 150.75
    assert client.post("/v1/risk/explain", json=float_payload).status_code == 422

    bool_payload = _payload(amount_cents=15_000)
    bool_payload["amount_cents"] = True
    assert client.post("/v1/risk/explain", json=bool_payload).status_code == 422
