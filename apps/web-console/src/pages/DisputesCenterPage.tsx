import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  Filter,
  Gavel,
  Lock,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  X,
} from 'lucide-react';
import { OpenDisputeModal } from '../components/OpenDisputeModal';
import { PaginationControls } from '../components/PaginationControls';
import { ProblemDetailAlert } from '../components/ProblemDetailAlert';
import { ResolveDisputeModal } from '../components/ResolveDisputeModal';
import { useAuth } from '../context/AuthContext';
import { formatCurrencyFromCents, parseSupportedCurrency } from '../lib/currency';
import { DISPUTE_STATUS_BADGE_MAP } from '../lib/domainBadges';
import { formatDateTimeParts, isValidUuid, truncateId } from '../lib/formatters';
import { ApiError } from '../lib/httpClient';
import { disputesService, type CreateDisputeResult } from '../services/disputesService';
import type {
  Dispute,
  DisputeReasonCode,
  DisputeStatus,
  PageResponse,
  ProblemDetail,
} from '../types/api';

interface DisputeFiltersState {
  status: DisputeStatus | '';
  reasonCode: DisputeReasonCode | '';
  paymentId: string;
}

interface DisputesNavigationState {
  openForPaymentId?: string;
  openForAmountCents?: number;
}

const INITIAL_FILTERS: DisputeFiltersState = {
  status: '',
  reasonCode: '',
  paymentId: '',
};

const STATUS_OPTIONS: Array<{ value: DisputeStatus | ''; label: string }> = [
  { value: '', label: 'Todos os status' },
  { value: 'OPEN', label: 'OPEN (Em aberto)' },
  { value: 'WON', label: 'WON (Ganha)' },
  { value: 'LOST', label: 'LOST (Perdida)' },
];

const REASON_CODE_OPTIONS: Array<{ value: DisputeReasonCode | ''; label: string }> = [
  { value: '', label: 'Todos os motivos' },
  { value: 'FRAUDULENT', label: 'FRAUDULENT' },
  { value: 'DUPLICATE', label: 'DUPLICATE' },
  { value: 'PRODUCT_NOT_RECEIVED', label: 'PRODUCT_NOT_RECEIVED' },
  { value: 'UNRECOGNIZED', label: 'UNRECOGNIZED' },
  { value: 'CREDIT_NOT_PROCESSED', label: 'CREDIT_NOT_PROCESSED' },
];

export function DisputesCenterPage() {
  const { user } = useAuth();
  const canOperate = user?.role === 'ADMIN' || user?.role === 'ANALYST';
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const [draftFilters, setDraftFilters] = useState<DisputeFiltersState>(INITIAL_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState<DisputeFiltersState>(INITIAL_FILTERS);
  const [filterError, setFilterError] = useState<string | null>(null);

  const [page, setPage] = useState(0);
  const [size, setSize] = useState(20);
  const [data, setData] = useState<PageResponse<Dispute> | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [problem, setProblem] = useState<ProblemDetail | null>(null);

  // Open Dispute Modal state
  const [isOpenModalOpen, setIsOpenModalOpen] = useState(false);
  const [prefillPaymentId, setPrefillPaymentId] = useState<string | null>(null);
  const [prefillAmountCents, setPrefillAmountCents] = useState<number | null>(null);
  const [lastCreatedResult, setLastCreatedResult] = useState<CreateDisputeResult | null>(null);

  // Resolve Dispute Modal state
  const [resolveTarget, setResolveTarget] = useState<Dispute | null>(null);
  const [lastResolvedDispute, setLastResolvedDispute] = useState<Dispute | null>(null);

  // Deep-link / shortcut from PaymentsExplorerPage
  useEffect(() => {
    if (!canOperate) {
      return;
    }

    const navState = location.state as DisputesNavigationState | null;
    const queryPaymentId = searchParams.get('paymentId');
    const candidatePaymentId = navState?.openForPaymentId ?? queryPaymentId;

    if (candidatePaymentId && isValidUuid(candidatePaymentId)) {
      setPrefillPaymentId(candidatePaymentId);
      setPrefillAmountCents(
        typeof navState?.openForAmountCents === 'number' ? navState.openForAmountCents : null,
      );
      setIsOpenModalOpen(true);

      if (queryPaymentId) {
        const nextParams = new URLSearchParams(searchParams);
        nextParams.delete('paymentId');
        setSearchParams(nextParams, { replace: true });
      }
    }
  }, [canOperate, location.state, searchParams, setSearchParams]);

  const loadDisputes = useCallback(async () => {
    setIsLoading(true);
    setProblem(null);

    try {
      const response = await disputesService.listDisputes({
        page,
        size,
        status: appliedFilters.status,
        reasonCode: appliedFilters.reasonCode,
        paymentId: appliedFilters.paymentId,
      });
      setData(response);
    } catch (error) {
      setData(null);
      if (error instanceof ApiError) {
        setProblem(error.problem);
      } else {
        setProblem({
          type: 'https://ledgerpulse.dev/errors/unexpected',
          title: 'Erro ao carregar disputas',
          status: 500,
          detail: 'Não foi possível consultar /api/v1/disputes.',
          instance: '/api/v1/disputes',
          correlationId: 'unavailable',
          timestamp: new Date().toISOString(),
        });
      }
    } finally {
      setIsLoading(false);
    }
  }, [page, size, appliedFilters]);

  useEffect(() => {
    void loadDisputes();
  }, [loadDisputes]);

  const handleApplyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFilterError(null);

    if (draftFilters.paymentId.trim() && !isValidUuid(draftFilters.paymentId)) {
      setFilterError('O filtro Payment ID deve conter um UUID válido.');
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

  const handleOpenManualModal = () => {
    if (!canOperate) return;
    setPrefillPaymentId(null);
    setPrefillAmountCents(null);
    setIsOpenModalOpen(true);
  };

  const handleDisputeCreated = (result: CreateDisputeResult) => {
    setIsOpenModalOpen(false);
    setPrefillPaymentId(null);
    setPrefillAmountCents(null);
    setLastCreatedResult(result);
    setLastResolvedDispute(null);
    void loadDisputes();
  };

  const handleDisputeResolved = (resolved: Dispute) => {
    setResolveTarget(null);
    setLastResolvedDispute(resolved);
    setLastCreatedResult(null);
    void loadDisputes();
  };

  const disputes = data?.items ?? [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-800/90 bg-slate-900/60 p-6 sm:flex-row sm:items-center">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-300">
            <ShieldAlert className="h-3.5 w-3.5" />
            <span>Disputes & Chargeback Lifecycle</span>
          </div>
          <h2 className="mt-3 text-xl font-semibold text-white">Central de Disputas</h2>
          <p className="mt-1 text-sm text-slate-400">
            Acompanhe contestações em aberto, retenções contábeis{' '}
            <code className="text-rose-300">DISPUTE_HOLD</code>, liberações{' '}
            <code className="text-emerald-300">DISPUTE_RELEASE</code> e tarifas{' '}
            <code className="text-amber-300">DISPUTE_FEE</code>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
          <button
            type="button"
            onClick={() => void loadDisputes()}
            disabled={isLoading}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-amber-500/40 hover:text-amber-300 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>

          <button
            type="button"
            disabled={!canOperate}
            onClick={handleOpenManualModal}
            title={
              canOperate
                ? 'Abrir nova disputa/chargeback com retenção DISPUTE_HOLD'
                : 'Abertura restrita a ADMIN e ANALYST'
            }
            className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
          >
            <PlusCircle className="h-3.5 w-3.5" />
            <span>Abrir Disputa</span>
          </button>
        </div>
      </section>

      {!canOperate && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 text-xs text-amber-100"
        >
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <p className="font-semibold text-amber-200">
              Modo somente leitura (Perfil {user?.role ?? 'VIEWER'})
            </p>
            <p className="mt-0.5 text-amber-100/80">
              Abertura e resolução de disputas são restritas aos perfis{' '}
              <code className="font-mono text-amber-200">ADMIN</code> e{' '}
              <code className="font-mono text-amber-200">ANALYST</code>. Você pode auditar o
              histórico de contestações normalmente.
            </p>
          </div>
        </div>
      )}

      {lastCreatedResult && (
        <div
          role="status"
          className="flex items-start justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-100"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold text-emerald-200">
                  Disputa {truncateId(lastCreatedResult.dispute.id)} aberta com retenção{' '}
                  {formatCurrencyFromCents(
                    lastCreatedResult.dispute.amountCents,
                    parseSupportedCurrency(lastCreatedResult.dispute.currency),
                  )}
                </p>
                {lastCreatedResult.idempotentReplay && (
                  <span className="rounded-md border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-sky-300">
                    X-Idempotent-Replay: true
                  </span>
                )}
              </div>
              <p className="mt-1 font-mono text-[11px] text-emerald-200/80">
                paymentId: {truncateId(lastCreatedResult.dispute.paymentId)} · holdLedgerTx:{' '}
                {truncateId(lastCreatedResult.dispute.holdLedgerTransactionId)} · status:{' '}
                {lastCreatedResult.dispute.status}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Fechar aviso de abertura"
            onClick={() => setLastCreatedResult(null)}
            className="rounded p-1 text-emerald-300 hover:bg-emerald-500/20"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {lastResolvedDispute && (
        <div
          role="status"
          className="flex items-start justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-100"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <div>
              <p className="font-semibold text-emerald-200">
                Disputa {truncateId(lastResolvedDispute.id)} resolvida como{' '}
                <strong className="font-mono">{lastResolvedDispute.status}</strong>.
              </p>
              <p className="mt-1 font-mono text-[11px] text-emerald-200/80">
                tarifa aplicada:{' '}
                {formatCurrencyFromCents(
                  lastResolvedDispute.disputeFeeCents,
                  parseSupportedCurrency(lastResolvedDispute.currency),
                )}
                {lastResolvedDispute.resolutionLedgerTransactionId
                  ? ` · resolutionLedgerTx: ${truncateId(lastResolvedDispute.resolutionLedgerTransactionId)}`
                  : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Fechar aviso de resolução"
            onClick={() => setLastResolvedDispute(null)}
            className="rounded p-1 text-emerald-300 hover:bg-emerald-500/20"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <section className="rounded-2xl border border-slate-800/90 bg-slate-900/60 p-5">
        <form onSubmit={handleApplyFilters} className="grid gap-3 sm:grid-cols-4">
          <div>
            <label
              htmlFor="disputes-filter-status"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Status
            </label>
            <select
              id="disputes-filter-status"
              value={draftFilters.status}
              onChange={(e) =>
                setDraftFilters((prev) => ({
                  ...prev,
                  status: e.target.value as DisputeStatus | '',
                }))
              }
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.label} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="disputes-filter-reason"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Motivo (`reasonCode`)
            </label>
            <select
              id="disputes-filter-reason"
              value={draftFilters.reasonCode}
              onChange={(e) =>
                setDraftFilters((prev) => ({
                  ...prev,
                  reasonCode: e.target.value as DisputeReasonCode | '',
                }))
              }
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
            >
              {REASON_CODE_OPTIONS.map((option) => (
                <option key={option.label} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="disputes-filter-payment"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Payment ID (`UUID`)
            </label>
            <input
              id="disputes-filter-payment"
              type="text"
              value={draftFilters.paymentId}
              onChange={(e) =>
                setDraftFilters((prev) => ({ ...prev, paymentId: e.target.value }))
              }
              placeholder="ex: 4d12a7e0-..."
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div className="flex items-end gap-2">
            <button
              type="button"
              onClick={handleClearFilters}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Limpar</span>
            </button>
            <button
              type="submit"
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-amber-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400"
            >
              <Filter className="h-3.5 w-3.5" />
              <span>Filtrar</span>
            </button>
          </div>
        </form>

        {filterError && (
          <p role="alert" className="mt-2.5 text-xs font-medium text-rose-400">
            {filterError}
          </p>
        )}
      </section>

      {problem && <ProblemDetailAlert problem={problem} onRetry={() => void loadDisputes()} />}

      {/* Table */}
      <section className="overflow-hidden rounded-2xl border border-slate-800/90 bg-slate-900/60">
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

        {!isLoading && !problem && disputes.length === 0 && (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-800 bg-slate-950 text-slate-400">
              <ShieldAlert className="h-6 w-6" />
            </div>
            <h3 className="mt-4 text-sm font-semibold text-white">Nenhuma disputa encontrada</h3>
            <p className="mt-1 max-w-md text-xs text-slate-400">
              Ajuste os filtros ou abra uma contestação a partir de um pagamento{' '}
              <code className="text-emerald-300">SETTLED</code>.
            </p>
          </div>
        )}

        {!isLoading && !problem && disputes.length > 0 && (
          <>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-800 text-left text-xs">
                <thead className="bg-slate-950/70 text-[11px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th scope="col" className="px-4 py-3.5 font-semibold">
                      Disputa / Payment
                    </th>
                    <th scope="col" className="px-4 py-3.5 font-semibold">
                      Motivo
                    </th>
                    <th scope="col" className="px-4 py-3.5 font-semibold">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-3.5 text-right font-semibold">
                      Valor Hold / Tarifa
                    </th>
                    <th scope="col" className="px-4 py-3.5 font-semibold">
                      Ledger / Notas
                    </th>
                    <th scope="col" className="px-4 py-3.5 text-right font-semibold">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {disputes.map((dispute) => {
                    const statusBadge = DISPUTE_STATUS_BADGE_MAP[dispute.status];
                    const currency = parseSupportedCurrency(dispute.currency);
                    const createdParts = formatDateTimeParts(dispute.createdAt);

                    return (
                      <tr key={dispute.id} className="hover:bg-slate-800/35">
                        <td className="px-4 py-3.5">
                          <p title={dispute.id} className="font-mono font-semibold text-white">
                            {truncateId(dispute.id)}
                          </p>
                          <p
                            title={dispute.paymentId}
                            className="mt-0.5 font-mono text-[11px] text-slate-400"
                          >
                            payment: {truncateId(dispute.paymentId)}
                          </p>
                          <p title={createdParts.utc} className="mt-0.5 text-[11px] text-slate-500">
                            {createdParts.local}
                          </p>
                        </td>

                        <td className="max-w-xs px-4 py-3.5">
                          <span className="inline-flex rounded-md border border-slate-700 bg-slate-950 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-200">
                            {dispute.reasonCode}
                          </span>
                          {dispute.reasonDescription && (
                            <p
                              title={dispute.reasonDescription}
                              className="mt-1 truncate text-[11px] text-slate-400"
                            >
                              {dispute.reasonDescription}
                            </p>
                          )}
                        </td>

                        <td className="whitespace-nowrap px-4 py-3.5">
                          <span
                            className={`inline-flex rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${statusBadge.badgeClass}`}
                          >
                            {statusBadge.label}
                          </span>
                        </td>

                        <td className="whitespace-nowrap px-4 py-3.5 text-right font-mono">
                          <p className="font-bold text-white">
                            {formatCurrencyFromCents(dispute.amountCents, currency)}
                          </p>
                          {dispute.disputeFeeCents > 0 && (
                            <p className="mt-0.5 text-[11px] text-amber-300">
                              taxa: {formatCurrencyFromCents(dispute.disputeFeeCents, currency)}
                            </p>
                          )}
                        </td>

                        <td className="max-w-xs px-4 py-3.5">
                          <p
                            title={dispute.holdLedgerTransactionId}
                            className="font-mono text-[11px] text-slate-400"
                          >
                            holdTx: {truncateId(dispute.holdLedgerTransactionId)}
                          </p>
                          {dispute.resolutionLedgerTransactionId && (
                            <p
                              title={dispute.resolutionLedgerTransactionId}
                              className="mt-0.5 font-mono text-[11px] text-emerald-300"
                            >
                              resTx: {truncateId(dispute.resolutionLedgerTransactionId)}
                            </p>
                          )}
                          {dispute.resolutionNotes && (
                            <p
                              title={dispute.resolutionNotes}
                              className="mt-0.5 truncate text-[11px] text-slate-300"
                            >
                              {dispute.resolutionNotes}
                            </p>
                          )}
                        </td>

                        <td className="whitespace-nowrap px-4 py-3.5 text-right">
                          {dispute.status === 'OPEN' ? (
                            <button
                              type="button"
                              disabled={!canOperate}
                              onClick={() => setResolveTarget(dispute)}
                              title={
                                canOperate
                                  ? 'Resolver disputa como WON ou LOST'
                                  : 'Resolução restrita a ADMIN e ANALYST'
                              }
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1.5 text-[11px] font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
                            >
                              <Gavel className="h-3.5 w-3.5" />
                              <span>Resolver</span>
                            </button>
                          ) : (
                            <span className="font-mono text-[11px] text-slate-500">
                              Encerrada
                            </span>
                          )}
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

      <OpenDisputeModal
        isOpen={isOpenModalOpen}
        initialPaymentId={prefillPaymentId}
        initialAmountCents={prefillAmountCents}
        onClose={() => setIsOpenModalOpen(false)}
        onDisputeCreated={handleDisputeCreated}
      />

      <ResolveDisputeModal
        dispute={resolveTarget}
        isOpen={Boolean(resolveTarget)}
        onClose={() => setResolveTarget(null)}
        onDisputeResolved={handleDisputeResolved}
      />
    </div>
  );
}
