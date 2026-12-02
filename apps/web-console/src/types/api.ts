export type UserRole = 'ADMIN' | 'ANALYST' | 'VIEWER';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface LoginResponse {
  accessToken: string;
  tokenType: string;
  expiresInSeconds: number;
  user: AuthUser;
}

export interface FieldValidationError {
  field: string;
  message: string;
}

export interface ProblemDetail {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance: string;
  correlationId: string;
  timestamp: string;
  errors?: FieldValidationError[];
}

export interface HealthResponse {
  status: string;
  service: string;
  version: string;
  timestamp: string;
}

export interface PageResponse<T> {
  items: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export type AccountType = 'MERCHANT' | 'PLATFORM_FEE' | 'ESCROW' | 'RECIPIENT';

export type AccountStatus = 'ACTIVE' | 'BLOCKED';

export interface Account {
  id: string;
  merchantId?: string | null;
  accountType: AccountType;
  holderName: string;
  currency: string;
  availableBalanceCents: number;
  pendingBalanceCents: number;
  status: AccountStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAccountRequest {
  merchantId?: string | null;
  accountType: AccountType;
  holderName: string;
  currency: string;
}

export type LedgerReferenceType =
  | 'PAYMENT_SETTLEMENT'
  | 'PAYMENT_REFUND'
  | 'MANUAL_ADJUSTMENT'
  | 'MERCHANT_PAYOUT'
  | 'DISPUTE_HOLD'
  | 'DISPUTE_RELEASE'
  | 'DISPUTE_FEE'
  | 'INTERNAL_TRANSFER';

export type EntryDirection = 'DEBIT' | 'CREDIT';

export interface LedgerTransactionSummary {
  id: string;
  referenceType: LedgerReferenceType;
  referenceId: string;
  description: string;
  currency: string;
  totalDebitCents: number;
  totalCreditCents: number;
  balanced: boolean;
  correlationId: string;
  createdAt: string;
}

export interface LedgerEntry {
  id: string;
  accountId: string;
  accountType: AccountType;
  direction: EntryDirection;
  amountCents: number;
  balanceAfterCents: number;
  createdAt: string;
}

export interface LedgerTransactionDetail extends LedgerTransactionSummary {
  entries: LedgerEntry[];
}

export type PaymentMethod = 'CARD' | 'PIX' | 'BOLETO';

export type PaymentStatus =
  | 'CREATED'
  | 'RISK_ANALYSIS'
  | 'AUTHORIZED'
  | 'MANUAL_REVIEW'
  | 'SETTLED'
  | 'DECLINED'
  | 'PARTIALLY_REFUNDED'
  | 'REFUNDED';

export type RiskDecision = 'APPROVE' | 'REVIEW' | 'BLOCK';

export type SplitType = 'PERCENTAGE' | 'FIXED';

export interface PaymentSplit {
  recipientAccountId: string;
  splitType: SplitType;
  percentageBps?: number | null;
  amountCents: number;
}

export interface Payment {
  id: string;
  merchantId: string;
  payerId: string;
  amountCents: number;
  platformFeeCents: number;
  netMerchantCents: number;
  currency: string;
  paymentMethod: PaymentMethod;
  description?: string | null;
  status: PaymentStatus;
  riskScore?: number | null;
  riskDecision?: RiskDecision | null;
  reasonCodes: string[];
  ledgerTransactionId?: string | null;
  idempotencyKey: string;
  correlationId: string;
  splits: PaymentSplit[];
  createdAt: string;
  updatedAt: string;
}

export interface RiskReviewItem {
  paymentId: string;
  merchantId: string;
  payerId: string;
  amountCents: number;
  platformFeeCents: number;
  netMerchantCents: number;
  currency: string;
  paymentMethod: PaymentMethod;
  description?: string | null;
  status: 'MANUAL_REVIEW';
  riskScore?: number | null;
  riskDecision?: RiskDecision | null;
  reasonCodes: string[];
  correlationId: string;
  createdAt: string;
}

export type RiskReviewDecisionType = 'APPROVE' | 'DECLINE';

export interface RiskReviewDecisionRequest {
  decision: RiskReviewDecisionType;
  justification: string;
}

export interface RiskReviewDecisionResponse {
  decisionId: string;
  paymentId: string;
  decision: RiskReviewDecisionType;
  paymentStatus: 'SETTLED' | 'DECLINED';
  ledgerTransactionId?: string | null;
  justification: string;
  reviewedByUserId: string;
  reviewedByEmail: string;
  reviewedAt: string;
}

export type WebhookEndpointStatus = 'ACTIVE' | 'PAUSED';

export interface WebhookEndpoint {
  id: string;
  merchantId: string;
  targetUrl: string;
  secretPreview: string;
  description?: string | null;
  status: WebhookEndpointStatus;
  subscribedEvents?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateWebhookEndpointRequest {
  merchantId: string;
  targetUrl: string;
  secret: string;
  description?: string | null;
  subscribedEvents?: string[] | null;
}

export interface UpdateWebhookSubscriptionsRequest {
  subscribedEvents: string[];
}

export type WebhookDeliveryStatus = 'PENDING' | 'RETRYING' | 'DELIVERED' | 'DLQ';

export interface WebhookDeliveryAttempt {
  attemptNumber: number;
  httpStatus?: number | null;
  latencyMs: number;
  signatureHeader: string;
  errorMessage?: string | null;
  attemptedAt: string;
}

export interface WebhookDelivery {
  id: string;
  eventId: string;
  eventType: string;
  merchantId: string;
  endpointId: string;
  targetUrl: string;
  correlationId: string;
  status: WebhookDeliveryStatus;
  attemptCount: number;
  maxAttempts: number;
  lastHttpStatus?: number | null;
  lastLatencyMs?: number | null;
  lastError?: string | null;
  signatureHeader?: string | null;
  createdAt: string;
  updatedAt: string;
  deliveredAt?: string | null;
  attempts: WebhookDeliveryAttempt[];
}

export interface DlqReplayResponse {
  deliveryId: string;
  eventId: string;
  status: WebhookDeliveryStatus;
  replayedAt: string;
  httpStatus?: number | null;
  latencyMs: number;
  errorMessage?: string | null;
}

export interface UpdateWebhookEndpointStatusRequest {
  status: WebhookEndpointStatus;
}

export interface RotateWebhookSecretResponse {
  endpointId: string;
  merchantId: string;
  signingSecret: string;
  secretPreview: string;
  rotatedAt: string;
}

export interface BatchDlqReplayRequest {
  merchantId?: string | null;
  eventType?: string | null;
  limit?: number | null;
}

export interface BatchDlqReplayResponse {
  requestedLimit: number;
  replayedCount: number;
  deliveredCount: number;
  failedCount: number;
  results: DlqReplayResponse[];
}

export type SinkMode = 'OK_200' | 'FAIL_500' | 'TIMEOUT';

export interface SinkModeResponse {
  mode: SinkMode;
  timeoutDelayMs: number;
  updatedAt: string;
}

export interface CreatePaymentSplitInput {
  recipientAccountId: string;
  splitType: SplitType;
  percentageBps?: number | null;
  amountCents?: number | null;
}

export interface CreatePaymentRequest {
  merchantId?: string | null;
  payerId: string;
  amountCents: number;
  currency: string;
  paymentMethod: PaymentMethod;
  description?: string | null;
  splits?: CreatePaymentSplitInput[];
}

export interface HourlySeriesPoint {
  hourLabel: string;
  volumeCents: number;
  paymentCount: number;
  averageRiskScore: number;
}

export interface DashboardSummaryResponse {
  tpvCents: number;
  totalPayments: number;
  settledCount: number;
  manualReviewCount: number;
  declinedCount: number;
  refundedCount: number;
  totalRefundedCents: number;
  approvalRateBps: number;
  averageRiskScore: number;
  hourlySeries: HourlySeriesPoint[];
  generatedAt: string;
}

export type SseDomainEventType =
  | 'payment.settled'
  | 'payment.manual_review_required'
  | 'payment.declined'
  | 'payment.refunded'
  | 'risk.feedback.recorded'
  | 'reconciliation.completed'
  | 'payout.settled'
  | 'dispute.opened'
  | 'dispute.resolved'
  | 'transfer.completed'
  | 'account.status_changed';

export interface SseDomainEvent {
  eventId: string;
  eventType: SseDomainEventType;
  schemaVersion: string;
  occurredAt: string;
  correlationId: string;
  merchantId?: string | null;
  payload: Record<string, unknown>;
}

export interface SseControlEvent {
  eventType: 'connected' | 'heartbeat';
  timestamp: string;
  message: string;
}

export interface CreateRefundRequest {
  amountCents?: number | null;
  reason: string;
}

export interface RecipientReversal {
  recipientAccountId: string;
  amountCents: number;
}

export interface RefundResponse {
  refundId: string;
  paymentId: string;
  ledgerTransactionId: string;
  amountCents: number;
  platformFeeReversedCents: number;
  netMerchantReversedCents: number;
  recipientReversals: RecipientReversal[];
  paymentStatus: 'PARTIALLY_REFUNDED' | 'REFUNDED';
  totalRefundedCents: number;
  remainingRefundableCents: number;
  reason: string;
  idempotencyKey: string;
  correlationId: string;
  createdAt: string;
}

export interface RefundListResponse {
  items: RefundResponse[];
}

export type ReconciliationStatus = 'BALANCED' | 'DIVERGENT';

export type ReconciliationTrigger = 'MANUAL' | 'SCHEDULED';

export interface ReconciliationReportResponse {
  id: string;
  status: ReconciliationStatus;
  checkedAccountsCount: number;
  divergentAccountsCount: number;
  checkedTransactionsCount: number;
  unbalancedTransactionsCount: number;
  totalSettledPaymentsCents: number;
  totalLedgerSettlementsCents: number;
  totalRefundsCents: number;
  totalLedgerRefundsCents: number;
  discrepancyCents: number;
  triggerSource: ReconciliationTrigger;
  findings: string[];
  correlationId: string;
  createdAt: string;
}

export type PayoutMethod = 'PIX' | 'BANK_TRANSFER';

export type PayoutStatus = 'SETTLED';

export interface CreatePayoutRequest {
  accountId: string;
  amountCents: number;
  currency: string;
  payoutMethod: PayoutMethod;
  destinationKey: string;
  description?: string | null;
}

export interface PayoutResponse {
  id: string;
  merchantId: string;
  accountId: string;
  accountType: AccountType;
  holderName: string;
  ledgerTransactionId: string;
  amountCents: number;
  payoutFeeCents: number;
  netPayoutCents: number;
  accountBalanceAfterCents: number;
  currency: string;
  payoutMethod: PayoutMethod;
  destinationKey: string;
  description?: string | null;
  status: PayoutStatus;
  idempotencyKey: string;
  correlationId: string;
  createdAt: string;
}

export type DisputeReasonCode =
  | 'FRAUDULENT'
  | 'DUPLICATE'
  | 'PRODUCT_NOT_RECEIVED'
  | 'UNRECOGNIZED'
  | 'CREDIT_NOT_PROCESSED';

export type DisputeStatus = 'OPEN' | 'WON' | 'LOST';

export type DisputeOutcome = 'WON' | 'LOST';

export interface Dispute {
  id: string;
  merchantId: string;
  paymentId: string;
  accountId: string;
  holdLedgerTransactionId: string;
  resolutionLedgerTransactionId?: string | null;
  amountCents: number;
  disputeFeeCents: number;
  currency: string;
  reasonCode: DisputeReasonCode;
  reasonDescription?: string | null;
  resolutionNotes?: string | null;
  status: DisputeStatus;
  resolvedBy?: string | null;
  resolvedAt?: string | null;
  idempotencyKey: string;
  correlationId: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateDisputeRequest {
  paymentId: string;
  amountCents: number;
  reasonCode: DisputeReasonCode;
  reasonDescription?: string | null;
}

export interface ResolveDisputeRequest {
  outcome: DisputeOutcome;
  resolutionNotes: string;
  applyDisputeFee?: boolean;
}

export interface CreateInternalTransferRequest {
  sourceAccountId: string;
  destinationAccountId: string;
  amountCents: number;
  currency: 'BRL';
  description?: string | null;
}

export interface InternalTransfer {
  id: string;
  sourceAccountId: string;
  sourceAccountType: AccountType;
  sourceHolderName: string;
  destinationAccountId: string;
  destinationAccountType: AccountType;
  destinationHolderName: string;
  ledgerTransactionId: string;
  amountCents: number;
  sourceBalanceAfterCents: number;
  destinationBalanceAfterCents: number;
  currency: string;
  description?: string | null;
  initiatedBy: string;
  idempotencyKey: string;
  correlationId: string;
  createdAt: string;
}

export type MerchantStatus = 'ACTIVE' | 'SUSPENDED';

export interface MerchantAdmin {
  id: string;
  name: string;
  defaultFeeBps: number;
  status: MerchantStatus;
  apiKeyFingerprint: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateMerchantRequest {
  name: string;
  defaultFeeBps: number;
}

export interface CreateMerchantResponse {
  id: string;
  name: string;
  defaultFeeBps: number;
  status: MerchantStatus;
  primaryAccountId: string;
  apiKey: string;
  apiKeyFingerprint: string;
  createdAt: string;
}

export interface UpdateMerchantStatusRequest {
  status: MerchantStatus;
}

export interface RotateMerchantApiKeyResponse {
  merchantId: string;
  name: string;
  apiKey: string;
  apiKeyFingerprint: string;
  rotatedAt: string;
}

export interface WebhookTestPingResponse {
  endpointId: string;
  targetUrl: string;
  delivered: boolean;
  httpStatus?: number | null;
  latencyMs: number;
  signatureHeader: string;
  errorMessage?: string | null;
  testedAt: string;
}

export interface WebhookSummaryResponse {
  totalEndpoints: number;
  activeEndpoints: number;
  pausedEndpoints: number;
  totalDeliveries: number;
  deliveredCount: number;
  pendingCount: number;
  retryingCount: number;
  dlqCount: number;
  averageLatencyMs: number;
}

export interface UpdateAccountStatusRequest {
  status: AccountStatus;
  reason?: string | null;
}

export interface OperatorAuditLog {
  id: string;
  actorUserId?: string | null;
  actorEmail: string;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  detailsJson: string;
  correlationId: string;
  createdAt: string;
}

export type OutboxEventStatus = 'PENDING' | 'PUBLISHED' | 'FAILED';

export interface OutboxSummary {
  totalEvents: number;
  pendingCount: number;
  publishedCount: number;
  failedCount: number;
}

export interface OutboxEventItem {
  id: string;
  aggregateType: string;
  aggregateId: string;
  merchantId: string;
  eventType: string;
  correlationId: string;
  status: OutboxEventStatus;
  attempts: number;
  lastError?: string | null;
  createdAt: string;
  publishedAt?: string | null;
}

export interface OutboxBatchRequeueResponse {
  requeuedCount: number;
  eventIds: string[];
}

export interface WebhookEndpointStats {
  endpointId: string;
  merchantId: string;
  status: WebhookEndpointStatus;
  totalDeliveries: number;
  deliveredCount: number;
  pendingCount: number;
  retryingCount: number;
  dlqCount: number;
  successRatePercent: number;
  averageLatencyMs: number;
  lastDeliveredAt?: string | null;
}

export type PaymentLinkStatus = 'ACTIVE' | 'DISABLED' | 'EXHAUSTED' | 'EXPIRED';

export interface PaymentLink {
  id: string;
  merchantId: string;
  code: string;
  title: string;
  description?: string | null;
  amountCents: number;
  currency: string;
  allowedMethods: PaymentMethod[];
  maxUses?: number | null;
  currentUses: number;
  status: PaymentLinkStatus;
  expiresAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreatePaymentLinkRequest {
  merchantId?: string | null;
  title: string;
  description?: string | null;
  amountCents: number;
  currency: 'BRL';
  allowedMethods: PaymentMethod[];
  maxUses?: number | null;
  expiresInHours?: number | null;
}

export interface PaymentLinkCheckoutRequest {
  payerId: string;
  paymentMethod: PaymentMethod;
}

export type UserStatus = 'ACTIVE' | 'INACTIVE';

export interface OperatorUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CreateOperatorUserRequest {
  name: string;
  email: string;
  password: string;
  role: UserRole;
}

export interface UpdateOperatorRoleRequest {
  role: UserRole;
}

export interface UpdateOperatorStatusRequest {
  status: UserStatus;
}





