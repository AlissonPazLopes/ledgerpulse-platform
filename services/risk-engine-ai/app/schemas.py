from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

PaymentMethodCode = Literal["CARD", "PIX", "BOLETO"]
RiskDecisionCode = Literal["APPROVE", "REVIEW", "BLOCK"]
DriftSeverityCode = Literal["LOW", "MEDIUM", "HIGH"]
ReasonCode = Literal[
    "VELOCITY_SPIKE",
    "HIGH_TICKET_NEW_ACCOUNT",
    "NIGHT_ANOMALY",
    "FOREIGN_IP_HIGH_AMOUNT",
    "ML_ANOMALY_DETECTED",
    "ML_HIGH_FRAUD_PROBABILITY",
]


def _require_strict_int(value: Any, field_name: str) -> int:
    if isinstance(value, bool) or isinstance(value, float) or not isinstance(value, int):
        raise ValueError(f"{field_name} must be an integer (float/bool/str are not allowed)")
    return value


class RiskHealthResponse(BaseModel):
    status: str
    modelLoaded: bool
    modelVersion: str


class ModelMetrics(BaseModel):
    precision: float = Field(ge=0.0, le=1.0)
    recall: float = Field(ge=0.0, le=1.0)
    f1Score: float = Field(ge=0.0, le=1.0)
    rocAuc: float = Field(ge=0.0, le=1.0)


class ModelInfoResponse(BaseModel):
    modelVersion: str
    algorithm: str
    features: list[str]
    metrics: ModelMetrics
    trainedAt: str


class RiskEvaluateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    payment_id: UUID
    merchant_id: UUID
    payer_id: Annotated[str, Field(min_length=1, max_length=120)]
    amount_cents: Annotated[int, Field(gt=0)]
    payment_method: PaymentMethodCode
    ip_country: Annotated[str, Field(pattern=r"^[A-Z]{2}$")]
    velocity_1h: Annotated[int, Field(ge=0)]
    hour_of_day: Annotated[int, Field(ge=0, le=23)]
    account_age_days: Annotated[int, Field(ge=0)]

    @field_validator("amount_cents", mode="before")
    @classmethod
    def validate_amount_cents_int(cls, value: Any) -> int:
        return _require_strict_int(value, "amount_cents")

    @field_validator("velocity_1h", mode="before")
    @classmethod
    def validate_velocity_int(cls, value: Any) -> int:
        return _require_strict_int(value, "velocity_1h")

    @field_validator("hour_of_day", mode="before")
    @classmethod
    def validate_hour_int(cls, value: Any) -> int:
        return _require_strict_int(value, "hour_of_day")

    @field_validator("account_age_days", mode="before")
    @classmethod
    def validate_account_age_int(cls, value: Any) -> int:
        return _require_strict_int(value, "account_age_days")

    @field_validator("payer_id")
    @classmethod
    def validate_payer_id_not_blank(cls, value: str) -> str:
        trimmed = value.strip()
        if not trimmed:
            raise ValueError("payer_id must not be blank")
        return trimmed


class RiskEvaluateResponse(BaseModel):
    risk_score: Annotated[int, Field(ge=0, le=100)]
    decision: RiskDecisionCode
    reason_codes: list[ReasonCode]
    model_version: str


class RiskRuleDefinition(BaseModel):
    code: ReasonCode
    description: str
    score_boost: Annotated[int, Field(ge=1, le=100)]
    conditions: Annotated[list[str], Field(min_length=1)]


class RiskRulesCatalogResponse(BaseModel):
    model_version: str
    algorithm: str
    review_threshold: Annotated[int, Field(ge=0, le=100)]
    block_threshold: Annotated[int, Field(ge=0, le=100)]
    rules: list[RiskRuleDefinition]


class RiskBatchEvaluateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    items: Annotated[list[RiskEvaluateRequest], Field(min_length=1, max_length=50)]


class RiskBatchEvaluateResponse(BaseModel):
    total: Annotated[int, Field(ge=1, le=50)]
    approve_count: Annotated[int, Field(ge=0)]
    review_count: Annotated[int, Field(ge=0)]
    block_count: Annotated[int, Field(ge=0)]
    avg_risk_score: Annotated[float, Field(ge=0.0, le=100.0)]
    max_risk_score: Annotated[int, Field(ge=0, le=100)]
    model_version: str
    results: list[RiskEvaluateResponse]


class TriggeredRuleDetail(BaseModel):
    code: ReasonCode
    score_boost: Annotated[int, Field(ge=1, le=100)]
    description: str


class RiskExplainFeatureValues(BaseModel):
    amount_cents: Annotated[int, Field(gt=0)]
    velocity_1h: Annotated[int, Field(ge=0)]
    hour_of_day: Annotated[int, Field(ge=0, le=23)]
    account_age_days: Annotated[int, Field(ge=0)]
    payment_method_code: Annotated[int, Field(ge=0, le=2)]
    is_foreign_ip: Annotated[int, Field(ge=0, le=1)]


class RiskExplainResponse(BaseModel):
    risk_score: Annotated[int, Field(ge=0, le=100)]
    decision: RiskDecisionCode
    reason_codes: list[ReasonCode]
    model_version: str
    review_threshold: Annotated[int, Field(ge=0, le=100)]
    block_threshold: Annotated[int, Field(ge=0, le=100)]
    random_forest_fraud_probability: Annotated[float, Field(ge=0.0, le=1.0)]
    random_forest_points: Annotated[int, Field(ge=0, le=45)]
    isolation_forest_anomaly: bool
    isolation_forest_points: Annotated[int, Field(ge=0, le=15)]
    deterministic_rules_boost: Annotated[int, Field(ge=0)]
    triggered_rules: list[TriggeredRuleDetail]
    feature_values: RiskExplainFeatureValues


class PolicyThresholdDistribution(BaseModel):
    review_threshold: Annotated[int, Field(ge=1, le=98)]
    block_threshold: Annotated[int, Field(ge=2, le=99)]
    approve_count: Annotated[int, Field(ge=0)]
    review_count: Annotated[int, Field(ge=0)]
    block_count: Annotated[int, Field(ge=0)]


class PolicyThresholdDelta(BaseModel):
    approve_delta: int
    review_delta: int
    block_delta: int


class RiskThresholdSimulationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    items: Annotated[list[RiskEvaluateRequest], Field(min_length=1, max_length=50)]
    review_threshold: Annotated[int, Field(ge=1, le=98)]
    block_threshold: Annotated[int, Field(ge=2, le=99)]

    @field_validator("review_threshold", mode="before")
    @classmethod
    def validate_review_threshold_int(cls, value: Any) -> int:
        return _require_strict_int(value, "review_threshold")

    @field_validator("block_threshold", mode="before")
    @classmethod
    def validate_block_threshold_int(cls, value: Any) -> int:
        return _require_strict_int(value, "block_threshold")

    @model_validator(mode="after")
    def validate_threshold_ordering(self) -> "RiskThresholdSimulationRequest":
        if self.block_threshold <= self.review_threshold:
            raise ValueError("block_threshold must be strictly greater than review_threshold")
        return self


class RiskThresholdSimulationResponse(BaseModel):
    total: Annotated[int, Field(ge=1, le=50)]
    model_version: str
    current_policy: PolicyThresholdDistribution
    candidate_policy: PolicyThresholdDistribution
    delta: PolicyThresholdDelta
    changed_decisions_count: Annotated[int, Field(ge=0)]


class FeatureDriftMetric(BaseModel):
    feature: str
    baseline_mean: float
    observed_mean: float
    shift_score: Annotated[float, Field(ge=0.0)]
    drifted: bool


class RiskDriftCheckRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    items: Annotated[list[RiskEvaluateRequest], Field(min_length=5, max_length=100)]


class RiskDriftCheckResponse(BaseModel):
    sample_size: Annotated[int, Field(ge=5, le=100)]
    model_version: str
    drift_detected: bool
    overall_severity: DriftSeverityCode
    feature_metrics: list[FeatureDriftMetric]
