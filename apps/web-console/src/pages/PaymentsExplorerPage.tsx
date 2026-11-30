import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import {
  CheckCircle2,
  Eye,
  Filter,
  Lock,
  Receipt,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  X,
} from 'lucide-react';
import { OpenDisputeModal } from '../components/OpenDisputeModal';
import { PaginationControls } from '../components/PaginationControls';
import { ProblemDetailAlert } from '../components/ProblemDetailAlert';
import { ReasonCodeChips } from '../components/ReasonCodeChips';
import { RefundPaymentModal } from '../components/RefundPaymentModal';
import { useAuth } from '../context/AuthContext';
import {
  formatBpsPercent,
  formatCurrencyFromCents,
  parseSupportedCurrency,
} from '../lib/currency';
import { PAYMENT_STATUS_BADGE_MAP } from '../lib/domainBadges';
import { formatDateTimeParts, isValidUuid, truncateId } from '../lib/formatters';
import { ApiError } from '../lib/httpClient';
import type { CreateDisputeResult } from '../services/disputesService';
import { paymentsService, type CreateRefundResult } from '../services/paymentsService';
import type {
  PageResponse,
  Payment,
  PaymentStatus,
  ProblemDetail,
  RefundResponse,
} from '../types/api';

interface PaymentFiltersState {
  status: PaymentStatus | '';
  merchantId: string;
}

const INITIAL_FILTERS: PaymentFiltersState = {
  status: '',
  merchantId: '',
};

const PAYMENT_STATUS_OPTIONS: Array<{ value: PaymentStatus | ''; label: string }> = [
  { value: '', label: 'Todos os status' },
  { value: 'SETTLED', label: 'SETTLED' },
  { value: 'PARTIALLY_REFUNDED', label: 'PARTIALLY_REFUNDED' },
  { value: 'REFUNDED', label: 'REFUNDED' },
  { value: 'MANUAL_REVIEW', label: 'MANUAL_REVIEW' },
  { value: 'DECLINED', label: 'DECLINED' },
  { value: 'AUTHORIZED', label: 'AUTHORIZED' },
  { value: 'RISK_ANALYSIS', label: 'RISK_ANALYSIS' },
  { value: 'CREATED', label: 'CREATED' },
];

function isRefundableStatus(status: PaymentStatus): boolean {
  return status === 'SETTLED' || status === 'PARTIALLY_REFUNDED';
}

export function PaymentsExplorerPage() {
  const { user } = useAuth();
  const inRouter = useInRouterContext();
  const canRefund = user?.role === 'ADMIN' || user?.role === 'ANALYST';

  const [draftFilters, setDraftFilters] = useState<PaymentFiltersState>(INITIAL_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState<PaymentFiltersState>(INITIAL_FILTERS);
  const [filterError, setFilterError] = useState<string | null>(null);

  const [page, setPage] = useState(0);
  const [size, setSize] = useState(20);
  const [data, setData] = useState<PageResponse<Payment> | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [problem, setProblem] = useState<ProblemDetail | null>(null);

  // Selected payment detail & refunds
  const [selectedPayment, setSelectedPayment] = useState<Payment | null>(null);
  const [refunds, setRefunds] = useState<RefundResponse[]>([]);
  const [refundsLoading, setRefundsLoading] = useState(false);
  const [refundsProblem, setRefundsProblem] = useState<ProblemDetail | null>(null);

  // Refund modal
  const [refundTargetPayment, setRefundTargetPayment] = useState<Payment | null>(null);
  const [refundModalExistingRefunds, setRefundModalExistingRefunds] = useState<RefundResponse[]>([]);
  const [lastRefundResult, setLastRefundResult] = useState<CreateRefundResult | null>(null);

  // Open Dispute modal shortcut
  const [disputeTargetPayment, setDisputeTargetPayment] = useState<Payment | null>(null);
  const [lastDisputeResult, setLastDisputeResult] = useState<CreateDisputeResult | null>(null);

  const loadPayments = useCallback(async () => {
    setIsLoading(true);
    setProblem(null);

    try {
      const response = await paymentsService.listPayments({
        page,
        size,
        status: appliedFilters.status,
        merchantId: appliedFilters.merchantId,
      });
      setData(response);
    } catch (error) {
      setData(null);
      if (error instanceof ApiError) {
        setProblem(error.problem);
      } else {
        setProblem({
          type: 'https://ledgerpulse.dev/errors/unexpected',
          title: 'Erro ao carregar pagamentos',
          status: 500,
          detail: 'Falha inesperada ao consultar /api/v1/payments.',
          instance: '/api/v1/payments',
          correlationId: 'unavailable',
          timestamp: new Date().toISOString(),
        });
      }
    } finally {
      setIsLoading(false);
    }
  }, [page, size, appliedFilters]);

  useEffect(() => {
    void loadPayments();
  }, [loadPayments]);

  const loadPaymentRefunds = useCallback(async (paymentId: string): Promise<RefundResponse[]> => {
    setRefundsLoading(true);
    setRefundsProblem(null);

    try {
      const response = await paymentsService.listRefunds(paymentId);
      setRefunds(response.items);
      return response.items;
    } catch (error) {
      setRefunds([]);
      if (error instanceof ApiError) {
        setRefundsProblem(error.problem);
      } else {
        setRefundsProblem({
          type: 'https://ledgerpulse.dev/errors/unexpected',
          title: 'Erro ao consultar estornos',
          status: 500,
          detail: 'Não foi possível carregar o histórico de estornos deste pagamento.',
          instance: `/api/v1/payments/${paymentId}/refunds`,
          correlationId: 'unavailable',
          timestamp: new Date().toISOString(),
        });
      }
      return [];
    } finally {
      setRefundsLoading(false);
    }
  }, []);

  const handleSelectPaymentDetails = async (payment: Payment) => {
    setSelectedPayment(payment);
    await loadPaymentRefunds(payment.id);
  };

  const handleOpenRefundModal = async (payment: Payment) => {
    if (!canRefund || !isRefundableStatus(payment.status)) {
      return;
    }
    setSelectedPayment(payment);
    const loadedRefunds = await loadPaymentRefunds(payment.id);
    setRefundModalExistingRefunds(loadedRefunds);
    setRefundTargetPayment(payment);
  };

  const handleRefundCreated = async (result: CreateRefundResult) => {
    setRefundTargetPayment(null);
    setLastRefundResult(result);
    await loadPayments();

    if (selectedPayment && selectedPayment.id === result.refund.paymentId) {
      setSelectedPayment((prev) =>
        prev ? { ...prev, status: result.refund.paymentStatus } : prev,
      );
      await loadPaymentRefunds(result.refund.paymentId);
    }
  };

  const handleDisputeCreated = (result: CreateDisputeResult) => {
    setDisputeTargetPayment(null);
    setLastDisputeResult(result);
    void loadPayments();
  };

  const handleApplyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFilterError(null);

    if (draftFilters.merchantId.trim() && !isValidUuid(draftFilters.merchantId)) {
      setFilterError('O campo Merchant ID deve conter um UUID válido.');
      return;
    }

    setPage(0);
    setAppliedFilters({ ...draftFilters });
  };

  const handleClearFilters = () => {
    setFilterError(null);
    setDraftFilters(INITIAL_FILTERS);
    setAppliedFilters(INITIAL_FILTERS);
    setPage(0);
  };

  const items = data?.items ?? [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-800/90 bg-slate-900/60 p-6 sm:flex-row sm:items-center">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
            <Receipt className="h-3.5 w-3.5" />
            <span>Ciclo de Pagamentos · Splits & Estornos Compensatórios</span>
          </div>
          <h2 className="mt-3 text-xl font-semibold text-white">Pagamentos & Estornos</h2>
          <p className="mt-1 text-sm text-slate-400">
            Consulte cobranças, splits calculados e execute estornos parciais ou integrais via
            lançamentos compensatórios append-only.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadPayments()}
          disabled={isLoading}
          className="inline-flex items-center gap-2 self-start rounded-xl border border-slate-700 bg-slate-950 px-4 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-emerald-500/40 hover:text-emerald-300 disabled:opacity-60 sm:self-center"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span>Atualizar</span>
        </button>
      </section>

      {/* RBAC Notice for VIEWER */}
      {!canRefund && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-200"
        >
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <p>
            <strong>Permissão somente leitura ({user?.role ?? 'VIEWER'}):</strong> você pode
            consultar pagamentos, splits e estornos, porém a criação de estornos via{' '}
            <code className="text-amber-100">POST /api/v1/payments/{'{id}'}/refunds</code> é
            restrita a <code className="text-amber-100">ADMIN</code> e{' '}
            <code className="text-amber-100">ANALYST</code>.
          </p>
        </div>
      )}

      {/* Refund Success / Replay Banner */}
      {lastRefundResult && (
        <div
          role="status"
          className="flex flex-col justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-100 sm:flex-row sm:items-center"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  Estorno{' '}
                  <strong className="font-mono">
                    {formatCurrencyFromCents(lastRefundResult.refund.amountCents, 'BRL')}
                  </strong>{' '}
                  registrado → status{' '}
                  <code className="font-mono font-semibold">
                    {lastRefundResult.refund.paymentStatus}
                  </code>
                  .
                </span>
                {lastRefundResult.idempotentReplay && (
                  <span className="rounded-full border border-sky-400/50 bg-sky-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-sky-200">
                    X-Idempotent-Replay: true
                  </span>
                )}
              </div>
              <p className="font-mono text-[11px] text-emerald-300/85">
                refundId: {truncateId(lastRefundResult.refund.refundId)} · saldo estornável
                restante:{' '}
                {formatCurrencyFromCents(
                  lastRefundResult.refund.remainingRefundableCents,
                  'BRL',
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Fechar aviso de estorno"
            onClick={() => setLastRefundResult(null)}
            className="self-end rounded p-1 text-emerald-300 hover:bg-emerald-500/20 sm:self-center"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Dispute Created Banner */}
      {lastDisputeResult && (
        <div
          role="status"
          className="flex flex-col justify-between gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-100 sm:flex-row sm:items-center"
        >
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  Disputa{' '}
                  <strong className="font-mono">
                    {truncateId(lastDisputeResult.dispute.id)}
                  </strong>{' '}
                  aberta com hold{' '}
                  <strong className="font-mono">
                    {formatCurrencyFromCents(
                      lastDisputeResult.dispute.amountCents,
                      parseSupportedCurrency(lastDisputeResult.dispute.currency),
                    )}
                  </strong>
                  .
                </span>
                {lastDisputeResult.idempotentReplay && (
                  <span className="rounded-full border border-sky-400/50 bg-sky-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-sky-200">
                    X-Idempotent-Replay: true
                  </span>
                )}
              </div>
              <p className="font-mono text-[11px] text-amber-200/85">
                holdLedgerTx: {truncateId(lastDisputeResult.dispute.holdLedgerTransactionId)} ·
                motivo: {lastDisputeResult.dispute.reasonCode}
                {inRouter && (
                  <>
                    {' · '}
                    <Link
                      to="/disputes"
                      className="font-sans font-semibold text-amber-300 underline hover:text-amber-200"
                    >
                      Ver na Central de Disputas
                    </Link>
                  </>
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Fechar aviso de disputa"
            onClick={() => setLastDisputeResult(null)}
            className="self-end rounded p-1 text-amber-300 hover:bg-amber-500/20 sm:self-center"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Filters */}
      <section className="rounded-2xl border border-slate-800/90 bg-slate-900/60 p-5">
        <form onSubmit={handleApplyFilters} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="payments-filter-status"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Status do Pagamento
              </label>
              <select
                id="payments-filter-status"
                value={draftFilters.status}
                onChange={(e) =>
                  setDraftFilters((prev) => ({
                    ...prev,
                    status: e.target.value as PaymentStatus | '',
                  }))
                }
                className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              >
                {PAYMENT_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.label} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="payments-filter-merchant"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Merchant ID (`UUID`)
              </label>
              <input
                id="payments-filter-merchant"
                type="text"
                value={draftFilters.merchantId}
                onChange={(e) =>
                  setDraftFilters((prev) => ({ ...prev, merchantId: e.target.value }))
                }
                placeholder="ex: 7b92c3e0-1f42-4876-a1e2-901283471234"
                className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          {filterError && (
            <p role="alert" className="text-xs font-medium text-rose-400">
              {filterError}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleClearFilters}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Limpar</span>
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
            >
              <Filter className="h-3.5 w-3.5" />
              <span>Filtrar Pagamentos</span>
            </button>
          </div>
        </form>
      </section>

      {problem && <ProblemDetailAlert problem={problem} onRetry={() => void loadPayments()} />}

      <div className="grid gap-6 xl:grid-cols-12">
        {/* Payments Table */}
        <section
          className={[
            'overflow-hidden rounded-2xl border border-slate-800/90 bg-slate-900/60',
            selectedPayment ? 'xl:col-span-7' : 'xl:col-span-12',
          ].join(' ')}
        >
          {isLoading && (
            <div className="space-y-3 p-6">
              {[1, 2, 3].map((row) => (
                <div
                  key={row}
                  className="h-14 animate-pulse rounded-xl border border-slate-800/80 bg-slate-950/60"
                />
              ))}
            </div>
          )}

          {!isLoading && !problem && items.length === 0 && (
            <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-800 bg-slate-950 text-slate-400">
                <Receipt className="h-6 w-6" />
              </div>
              <h3 className="mt-4 text-sm font-semibold text-white">
                Nenhum pagamento encontrado
              </h3>
              <p className="mt-1 max-w-md text-xs text-slate-400">
                Crie uma cobrança no Simulador Checkout para acompanhar pagamentos e executar
                estornos.
              </p>
            </div>
          )}

          {!isLoading && !problem && items.length > 0 && (
            <>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-800 text-left text-xs">
                  <thead className="bg-slate-950/70 text-[11px] uppercase tracking-wider text-slate-400">
                    <tr>
                      <th scope="col" className="px-4 py-3.5 font-semibold">
                        Pagamento / Data
                      </th>
                      <th scope="col" className="px-4 py-3.5 font-semibold">
                        Status
                      </th>
                      <th scope="col" className="px-4 py-3.5 text-right font-semibold">
                        Valor Bruto
                      </th>
                      <th scope="col" className="px-4 py-3.5 text-right font-semibold">
                        Líquido
                      </th>
                      <th scope="col" className="px-4 py-3.5 text-right font-semibold">
                        Ações
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {items.map((payment) => {
                      const currency = parseSupportedCurrency(payment.currency);
                      const statusBadge = PAYMENT_STATUS_BADGE_MAP[payment.status];
                      const dateParts = formatDateTimeParts(payment.createdAt);
                      const refundable = isRefundableStatus(payment.status);
                      const isSelected = selectedPayment?.id === payment.id;

                      return (
                        <tr
                          key={payment.id}
                          onClick={() => void handleSelectPaymentDetails(payment)}
                          className={[
                            'cursor-pointer transition-colors hover:bg-slate-800/40',
                            isSelected ? 'bg-slate-800/50' : '',
                          ].join(' ')}
                        >
                          <td className="px-4 py-3.5">
                            <p className="font-semibold text-white">
                              {payment.description || payment.payerId}
                            </p>
                            <p
                              title={payment.id}
                              className="mt-0.5 font-mono text-[11px] text-slate-400"
                            >
                              {truncateId(payment.id)} · {payment.paymentMethod}
                            </p>
                            <p title={dateParts.utc} className="mt-0.5 text-[11px] text-slate-500">
                              {dateParts.local}
                            </p>
                          </td>

                          <td className="whitespace-nowrap px-4 py-3.5">
                            <span
                              className={`inline-flex rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${statusBadge.badgeClass}`}
                            >
                              {statusBadge.label}
                            </span>
                            {payment.riskScore !== null && payment.riskScore !== undefined && (
                              <p className="mt-1 font-mono text-[11px] text-slate-400">
                                score: {payment.riskScore}
                              </p>
                            )}
                          </td>

                          <td className="whitespace-nowrap px-4 py-3.5 text-right font-mono font-bold text-white">
                            {formatCurrencyFromCents(payment.amountCents, currency)}
                          </td>

                          <td className="whitespace-nowrap px-4 py-3.5 text-right font-mono text-emerald-300">
                            {formatCurrencyFromCents(payment.netMerchantCents, currency)}
                          </td>

                          <td className="whitespace-nowrap px-4 py-3.5 text-right">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void handleSelectPaymentDetails(payment);
                                }}
                                aria-label={`Detalhes do pagamento ${payment.id}`}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:border-sky-500/40 hover:text-sky-200"
                              >
                                <Eye className="h-3.5 w-3.5" />
                                <span>Detalhes</span>
                              </button>

                              {refundable && (
                                <>
                                  <button
                                    type="button"
                                    disabled={!canRefund}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      void handleOpenRefundModal(payment);
                                    }}
                                    title={
                                      canRefund
                                        ? 'Estornar total ou parcialmente'
                                        : 'Estornos restritos a ADMIN e ANALYST'
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg bg-violet-500 px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-violet-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                    <span>Estornar</span>
                                  </button>

                                  <button
                                    type="button"
                                    disabled={!canRefund}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      setDisputeTargetPayment(payment);
                                    }}
                                    title={
                                      canRefund
                                        ? 'Abrir disputa/chargeback com retenção DISPUTE_HOLD'
                                        : 'Disputas restritas a ADMIN e ANALYST'
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 transition-colors hover:bg-amber-500/25 disabled:cursor-not-allowed disabled:border-slate-800 disabled:bg-slate-800 disabled:text-slate-500"
                                  >
                                    <ShieldAlert className="h-3.5 w-3.5" />
                                    <span>Abrir Disputa</span>
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {data && (
                <PaginationControls
                  page={data.page}
                  size={data.size}
                  totalElements={data.totalElements}
                  totalPages={data.totalPages}
                  isLoading={isLoading}
                  onPageChange={(nextPage) => setPage(nextPage)}
                  onSizeChange={(nextSize) => {
                    setSize(nextSize);
                    setPage(0);
                  }}
                />
              )}
            </>
          )}
        </section>

        {/* Details & Refunds History Panel */}
        {selectedPayment && (
          <aside
            aria-label="Detalhes e histórico de estornos"
            className="space-y-5 rounded-2xl border border-slate-800/90 bg-slate-900/60 p-5 xl:col-span-5"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-4">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-white">Detalhes do Pagamento</h3>
                <p className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
                  {selectedPayment.id}
                </p>
              </div>

              <div className="flex items-center gap-2">
                {isRefundableStatus(selectedPayment.status) && (
                  <>
                    <button
                      type="button"
                      disabled={!canRefund}
                      onClick={() => void handleOpenRefundModal(selectedPayment)}
                      className="inline-flex items-center gap-1 rounded-lg bg-violet-500 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-violet-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Estornar</span>
                    </button>
                    <button
                      type="button"
                      disabled={!canRefund}
                      onClick={() => setDisputeTargetPayment(selectedPayment)}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25 disabled:cursor-not-allowed disabled:border-slate-800 disabled:bg-slate-800 disabled:text-slate-500"
                    >
                      <ShieldAlert className="h-3.5 w-3.5" />
                      <span>Disputar</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  aria-label="Fechar painel de detalhes"
                  onClick={() => setSelectedPayment(null)}
                  className="rounded-lg border border-slate-800 bg-slate-950 p-1.5 text-slate-400 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <dl className="grid gap-3 rounded-xl border border-slate-800 bg-slate-950/75 p-4 text-xs sm:grid-cols-3">
              <div>
                <dt className="text-slate-400">Bruto</dt>
                <dd className="mt-0.5 font-mono font-bold text-white">
                  {formatCurrencyFromCents(
                    selectedPayment.amountCents,
                    parseSupportedCurrency(selectedPayment.currency),
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-slate-400">Taxa Plataforma</dt>
                <dd className="mt-0.5 font-mono text-violet-300">
                  {formatCurrencyFromCents(
                    selectedPayment.platformFeeCents,
                    parseSupportedCurrency(selectedPayment.currency),
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-slate-400">Líquido Merchant</dt>
                <dd className="mt-0.5 font-mono font-semibold text-emerald-300">
                  {formatCurrencyFromCents(
                    selectedPayment.netMerchantCents,
                    parseSupportedCurrency(selectedPayment.currency),
                  )}
                </dd>
              </div>
            </dl>

            {/* Splits */}
            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Splits ({selectedPayment.splits.length})
              </h4>
              {selectedPayment.splits.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-800 px-3 py-3 text-xs text-slate-500">
                  Sem splits de recebedores neste pagamento.
                </p>
              ) : (
                <ul className="space-y-2">
                  {selectedPayment.splits.map((split) => (
                    <li
                      key={split.recipientAccountId}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-mono text-slate-200">
                          {split.recipientAccountId}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {split.splitType}
                          {split.percentageBps ? ` · ${formatBpsPercent(split.percentageBps)}` : ''}
                        </p>
                      </div>
                      <span className="font-mono font-semibold text-sky-300">
                        {formatCurrencyFromCents(
                          split.amountCents,
                          parseSupportedCurrency(selectedPayment.currency),
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {selectedPayment.reasonCodes.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Sinais Antifraude
                </h4>
                <ReasonCodeChips reasonCodes={selectedPayment.reasonCodes} />
              </div>
            )}

            {/* Refunds History */}
            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Histórico de Estornos ({refunds.length})
              </h4>

              {refundsProblem && (
                <ProblemDetailAlert
                  problem={refundsProblem}
                  onRetry={() => void loadPaymentRefunds(selectedPayment.id)}
                />
              )}

              {refundsLoading && (
                <div className="h-20 animate-pulse rounded-xl border border-slate-800 bg-slate-950/60" />
              )}

              {!refundsLoading && !refundsProblem && refunds.length === 0 && (
                <p className="rounded-xl border border-dashed border-slate-800 px-3 py-4 text-center text-xs text-slate-500">
                  Nenhum estorno registrado para este pagamento.
                </p>
              )}

              {!refundsLoading && !refundsProblem && refunds.length > 0 && (
                <ul className="space-y-2.5">
                  {refunds.map((refund) => (
                    <li
                      key={refund.refundId}
                      className="rounded-xl border border-slate-800 bg-slate-950/75 p-3.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono font-bold text-violet-300">
                          {formatCurrencyFromCents(
                            refund.amountCents,
                            parseSupportedCurrency(selectedPayment.currency),
                          )}
                        </span>
                        <span className="font-mono text-[11px] text-slate-400">
                          {formatDateTimeParts(refund.createdAt).local}
                        </span>
                      </div>
                      <p className="mt-1 text-slate-200">{refund.reason}</p>
                      <p className="mt-1 font-mono text-[11px] text-slate-400">
                        taxa rev.:{' '}
                        {formatCurrencyFromCents(refund.platformFeeReversedCents, 'BRL')} ·
                        merchant rev.:{' '}
                        {formatCurrencyFromCents(refund.netMerchantReversedCents, 'BRL')}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                        ledgerTx: {truncateId(refund.ledgerTransactionId)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </aside>
        )}
      </div>

      <RefundPaymentModal
        payment={refundTargetPayment}
        existingRefunds={refundModalExistingRefunds}
        isOpen={Boolean(refundTargetPayment)}
        onClose={() => setRefundTargetPayment(null)}
        onRefundCreated={(res) => void handleRefundCreated(res)}
      />

      <OpenDisputeModal
        isOpen={Boolean(disputeTargetPayment)}
        initialPaymentId={disputeTargetPayment?.id ?? null}
        initialAmountCents={disputeTargetPayment?.amountCents ?? null}
        onClose={() => setDisputeTargetPayment(null)}
        onDisputeCreated={handleDisputeCreated}
      />
    </div>
  );
}
