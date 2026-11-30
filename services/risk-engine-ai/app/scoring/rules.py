from dataclasses import dataclass

from app.schemas import ReasonCode, RiskEvaluateRequest, RiskRuleDefinition

VELOCITY_SPIKE_MIN_COUNT = 5
VELOCITY_SPIKE_BOOST = 30

HIGH_TICKET_MIN_CENTS = 100_000
NEW_ACCOUNT_MAX_DAYS = 14
HIGH_TICKET_NEW_ACCOUNT_BOOST = 30

NIGHT_HOUR_START = 0
NIGHT_HOUR_END = 5
NIGHT_ANOMALY_MIN_CENTS = 50_000
NIGHT_ANOMALY_BOOST = 22

FOREIGN_IP_DEFAULT_COUNTRY = "BR"
FOREIGN_IP_MIN_CENTS = 50_000
FOREIGN_IP_BOOST = 25


@dataclass(frozen=True)
class DeterministicRulesResult:
    score_boost: int
    reason_codes: list[ReasonCode]


def get_rule_catalog() -> list[RiskRuleDefinition]:
    """Return the official explainable deterministic rules catalog."""
    return [
        RiskRuleDefinition(
            code="VELOCITY_SPIKE",
            description="Pico de velocidade na ultima hora (>= 5 transacoes)",
            score_boost=VELOCITY_SPIKE_BOOST,
            conditions=[f"velocity_1h >= {VELOCITY_SPIKE_MIN_COUNT}"],
        ),
        RiskRuleDefinition(
            code="HIGH_TICKET_NEW_ACCOUNT",
            description="Ticket alto em conta com poucos dias de historico",
            score_boost=HIGH_TICKET_NEW_ACCOUNT_BOOST,
            conditions=[
                f"amount_cents >= {HIGH_TICKET_MIN_CENTS}",
                f"account_age_days <= {NEW_ACCOUNT_MAX_DAYS}",
            ],
        ),
        RiskRuleDefinition(
            code="NIGHT_ANOMALY",
            description="Transacao de valor elevado durante a madrugada",
            score_boost=NIGHT_ANOMALY_BOOST,
            conditions=[
                f"{NIGHT_HOUR_START} <= hour_of_day <= {NIGHT_HOUR_END}",
                f"amount_cents >= {NIGHT_ANOMALY_MIN_CENTS}",
            ],
        ),
        RiskRuleDefinition(
            code="FOREIGN_IP_HIGH_AMOUNT",
            description="Origem IP fora do Brasil combinada com ticket elevado",
            score_boost=FOREIGN_IP_BOOST,
            conditions=[
                f'ip_country != "{FOREIGN_IP_DEFAULT_COUNTRY}"',
                f"amount_cents >= {FOREIGN_IP_MIN_CENTS}",
            ],
        ),
    ]


def evaluate_deterministic_rules(request: RiskEvaluateRequest) -> DeterministicRulesResult:
    """Evaluate explainable deterministic anti-fraud heuristics using integer cent thresholds."""
    boost = 0
    codes: list[ReasonCode] = []

    if request.velocity_1h >= VELOCITY_SPIKE_MIN_COUNT:
        boost += VELOCITY_SPIKE_BOOST
        codes.append("VELOCITY_SPIKE")

    if (
        request.amount_cents >= HIGH_TICKET_MIN_CENTS
        and request.account_age_days <= NEW_ACCOUNT_MAX_DAYS
    ):
        boost += HIGH_TICKET_NEW_ACCOUNT_BOOST
        codes.append("HIGH_TICKET_NEW_ACCOUNT")

    if (
        NIGHT_HOUR_START <= request.hour_of_day <= NIGHT_HOUR_END
        and request.amount_cents >= NIGHT_ANOMALY_MIN_CENTS
    ):
        boost += NIGHT_ANOMALY_BOOST
        codes.append("NIGHT_ANOMALY")

    if (
        request.ip_country != FOREIGN_IP_DEFAULT_COUNTRY
        and request.amount_cents >= FOREIGN_IP_MIN_CENTS
    ):
        boost += FOREIGN_IP_BOOST
        codes.append("FOREIGN_IP_HIGH_AMOUNT")

    return DeterministicRulesResult(score_boost=boost, reason_codes=codes)
